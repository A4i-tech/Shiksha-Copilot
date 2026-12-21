const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");
const UserManager = require("../../managers/user.manager");
const User = require("../../models/user.model");
const Role = require("../../models/role.model");
const { getClasswithGroupedSubjects } = require("../../aggregation/user.aggregation");
const { sectionId } = require("../../helper/section.helper");

describe("teacher save keeps stored section and room (real MongoDB)", () => {
  let mongoServer;
  const manager = new UserManager();
  const teacherId = new mongoose.Types.ObjectId();
  const schoolId = new mongoose.Types.ObjectId();
  const roleId = new mongoose.Types.ObjectId();
  const room = { projector: true, ifpPanel: false, power: "reliable" };
  const actor = { _id: teacherId, roles: [{ role: { isSuperUser: true, isDeleted: false, permissions: [], scopeType: "GLOBAL" }, dep: null }] };
  const sentWithoutSection = [{ board: "CBSE", class: 8, medium: "English", subject: "Maths", name: "Class 8", sem: 1 }];

  const saves = {
    "teacher update": (classes) => manager.update(teacherId, { profiles: { teacher: { classes } } }, actor),
    "self profile": async (classes) => manager.setProfile(await User.findById(teacherId).populate("roles.role"), { classes }),
  };

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
    jest.spyOn(manager, "validateTeacherClassAssignments").mockResolvedValue();
  });

  beforeEach(async () => {
    await mongoose.connection.dropDatabase();
    await Role.collection.insertOne({ _id: roleId, name: "Teacher", scopeType: "SCHOOL", permissions: [], isSuperUser: false, isDeleted: false });
    await User.collection.insertOne({
      _id: teacherId,
      identity: { name: "Test Teacher", phone: "9000000002" },
      roles: [{ role: roleId, dep: schoolId }],
      profiles: {
        teacher: {
          classes: [{ board: "CBSE", class: 8, medium: "English", subject: "Maths", name: "Class 8", sem: 1, section: "8B", room }],
        },
      },
    });
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  describe.each(Object.keys(saves))("%s", (path) => {
    it("keeps both stored sections when two items of the same class send no section", async () => {
      const base = { board: "CBSE", class: 8, medium: "English", subject: "Maths", name: "Class 8", sem: 1 };
      await User.updateOne({ _id: teacherId }, { "profiles.teacher.classes": [{ ...base, section: "A", room }, { ...base, section: "B", room: null }] });

      await saves[path]([{ ...base }, { ...base }]);

      const after = await User.findById(teacherId).lean();
      expect(after.profiles.teacher.classes.map((c) => c.section)).toEqual(["A", "B"]);
    });

    it("keeps stored section, room and sectionId when the item sends neither", async () => {
      const [before] = await getClasswithGroupedSubjects(teacherId.toString());
      const sectionIdBefore = sectionId(schoolId, before.board, before.medium, before.class, before.section);

      await saves[path](sentWithoutSection);

      const [after] = await getClasswithGroupedSubjects(teacherId.toString());
      expect(after.section).toBe("8B");
      expect(after.room).toEqual(room);
      expect(sectionId(schoolId, after.board, after.medium, after.class, after.section)).toBe(sectionIdBefore);
    });

    it("keeps the section the item sends", async () => {
      await saves[path]([{ ...sentWithoutSection[0], section: "C" }]);

      const [after] = await getClasswithGroupedSubjects(teacherId.toString());
      expect(after.section).toBe("C");
    });
  });
});
