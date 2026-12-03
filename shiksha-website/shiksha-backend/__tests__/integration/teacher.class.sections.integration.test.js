const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");
const User = require("../../models/user.model");
const { getClasswithGroupedSubjects } = require("../../aggregation/user.aggregation");

describe("teacher classes grouped by section (real MongoDB)", () => {
  let mongoServer;
  const teacherId = new mongoose.Types.ObjectId();
  const room8A = { projector: true, ifpPanel: false, power: "reliable" };
  const room8B = { projector: false, ifpPanel: true, power: "intermittent" };
  const roomNoSection = { projector: false, ifpPanel: false, power: "none" };

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
    // Raw insert skips the schema default, so the class with no section stays unset.
    await User.collection.insertOne({
      _id: teacherId,
      identity: { name: "Test Teacher", phone: "9000000001" },
      roles: [],
      profiles: {
        teacher: {
          classes: [
            { board: "CBSE", class: 8, medium: "English", subject: "Maths", name: "Class 8", sem: 1, section: "8A", room: room8A },
            { board: "CBSE", class: 8, medium: "English", subject: "Maths", name: "Class 8", sem: 1, section: "8B", room: room8B },
            { board: "CBSE", class: 8, medium: "English", subject: "Maths", name: "Class 8", sem: 1, room: roomNoSection },
          ],
        },
      },
    });
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  it("keeps 8A and 8B apart with their own rooms and reads a missing section as A", async () => {
    const groups = await getClasswithGroupedSubjects(teacherId.toString());
    expect(groups).toHaveLength(3);

    const bySection = Object.fromEntries(groups.map((g) => [g.section, g]));
    expect(bySection["8A"].room).toEqual(room8A);
    expect(bySection["8B"].room).toEqual(room8B);
    expect(bySection["A"].room).toEqual(roomNoSection);
  });
});
