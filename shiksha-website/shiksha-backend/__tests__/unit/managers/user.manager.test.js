const Role = require("../../../models/role.model");
const UserManager = require("../../../managers/user.manager");

jest.mock("../../../helper/scope.helper", () => ({
  ...jest.requireActual("../../../helper/scope.helper"),
  assertCanAssign: jest.fn().mockResolvedValue("school1"),
}));

const assignment = (changes = {}) => ({ board: "board", medium: "English", class: 5, name: "Math", subject: "Mathematics", sem: 1, ...changes });
const curriculum = () => [{
  _id: "board",
  medium: [{ medium: "English", isDeleted: false, classDetails: [{ standard: 5 }, { standard: 6 }] }],
  subjects: [{ _id: "Math", subjects: [{ subjectName: "Mathematics", sem: 1, isDeleted: false, applicableClasses: [5] }] }],
}, {
  _id: "other",
  medium: [{ medium: "English", isDeleted: false, classDetails: [{ standard: 5 }] }],
  subjects: [],
}];

describe("UserManager.validateTeacherClassAssignments", () => {
  let manager;
  let getCurriculum;

  beforeEach(() => {
    manager = new UserManager();
    getCurriculum = jest.fn().mockResolvedValue(curriculum());
    manager.classDao = { getGroupClassesByBoard: getCurriculum };
  });

  test.each([undefined, []])("skips empty classes %#", async (classes) => {
    await manager.validateTeacherClassAssignments(classes, "school");
    expect(getCurriculum).not.toHaveBeenCalled();
  });

  it("accepts a valid assignment", async () => {
    await expect(manager.validateTeacherClassAssignments([assignment()], "school")).resolves.toBeUndefined();
    expect(getCurriculum).toHaveBeenCalledWith("school");
  });

  test.each([
    ["subject from another board", { board: "other" }],
    ["medium mismatch", { medium: "Kannada" }],
    ["missing standard", { class: 7 }],
    ["restricted class", { class: 6 }],
    ["semester mismatch", { sem: 2 }],
  ])("rejects %s", async (_, changes) => {
    await expect(manager.validateTeacherClassAssignments([assignment(changes)], "school")).rejects.toMatchObject({ name: "AppError", statusCode: 400 });
  });

  it("rejects a deleted medium", async () => {
    const data = curriculum();
    data[0].medium[0].isDeleted = true;
    getCurriculum.mockResolvedValue(data);
    await expect(manager.validateTeacherClassAssignments([assignment()], "school")).rejects.toMatchObject({ name: "AppError", statusCode: 400 });
  });

  it("accepts the same class and subject in two sections", async () => {
    await expect(manager.validateTeacherClassAssignments([assignment({ section: "8A" }), assignment({ section: "8B" })], "school")).resolves.toBeUndefined();
  });

  it("accepts a subject with no class restriction", async () => {
    const data = curriculum();
    data[0].subjects[0].subjects[0].applicableClasses = [];
    getCurriculum.mockResolvedValue(data);
    await expect(manager.validateTeacherClassAssignments([assignment({ class: 6 })], "school")).resolves.toBeUndefined();
  });
  it("skips classes the teacher already holds, even if master data no longer has them", async () => {
    const stale = assignment({ name: "Social Studies", subject: "social studies" });
    await expect(manager.validateTeacherClassAssignments([stale, assignment()], "school", [stale])).resolves.toBeUndefined();
  });

  it("still validates a stored class whose sem changed", async () => {
    const stored = assignment({ name: "Social Studies", subject: "social studies" });
    await expect(manager.validateTeacherClassAssignments([{ ...stored, sem: 2 }], "school", [stored])).rejects.toMatchObject({ statusCode: 400 });
  });

  it("still rejects a new invalid class next to stored ones", async () => {
    const stored = assignment({ name: "Social Studies", subject: "social studies" });
    await expect(manager.validateTeacherClassAssignments([stored, assignment({ class: 7 })], "school", [stored])).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe("UserManager.update teacher profile", () => {
  const actor = { _id: "actor", roles: [{ role: { isSuperUser: true } }] };
  const payload = { roles: [{ roleId: "r1", dep: "school1" }] };
  const emptyProfile = { facilities: [], classes: [], isProfileCompleted: false };
  let manager;

  const run = async (profiles, body = payload) => {
    const user = { _id: "u1", identity: {}, roles: [], profiles, save: jest.fn() };
    manager.dao = { getById: jest.fn().mockResolvedValue(user) };
    await manager.update("u1", body, actor);
    return user;
  };

  beforeEach(() => {
    jest.spyOn(Role, "find").mockResolvedValue([{ _id: "r1", scopeType: "SCHOOL" }]);
    manager = new UserManager();
  });

  afterEach(() => jest.restoreAllMocks());

  it("recreates the teacher profile when a school role is added back", async () => {
    expect((await run({})).profiles.teacher).toEqual(emptyProfile);
  });

  it("does not make a school admin a teacher", async () => {
    expect((await run({ admin: { state: "KA" } })).profiles.teacher).toBeUndefined();
  });

  it("fills the missing fields of a partial teacher payload", async () => {
    const user = await run({}, { ...payload, profiles: { teacher: { facilities: ["lab"] } } });
    expect(user.profiles.teacher).toEqual({ ...emptyProfile, facilities: ["lab"] });
  });
});
