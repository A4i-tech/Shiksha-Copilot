const UserManager = require("../../../managers/user.manager");
const UserDao = require("../../../dao/user.dao");
const SchoolDao = require("../../../dao/school.dao");
const School = require("../../../models/school.model");
const AuditLog = require("../../../models/audit.log.model");
const AppError = require("../../../helper/app.error");

jest.mock("../../../dao/user.dao");
jest.mock("../../../dao/school.dao");
jest.mock("../../../models/school.model");
jest.mock("../../../models/role.model");
jest.mock("../../../models/user.model");
jest.mock("../../../models/audit.log.model");

const OWN_ID = "aaaaaaaaaaaaaaaaaaaaaaaa";
const actor = { _id: OWN_ID, identity: { name: "Admin" }, roles: [{ role: { isSuperUser: true } }] };
const stateActor = (permissions) => ({ ...actor, roles: [{ role: { scopeType: "STATE", permissions }, dep: { state: "KA" } }] });
const teacher = (id, extra = {}) => ({ _id: id, isDeleted: false, profiles: { teacher: {} }, roles: [{ _id: `a${id}`, role: { _id: "std", scopeType: "SCHOOL" }, dep: `school-${id}` }], ...extra });

describe("UserManager bulkDelete and bulkEdit", () => {
  let manager;
  let dao;
  let schoolDao;

  beforeEach(() => {
    jest.clearAllMocks();
    dao = { getByIds: jest.fn().mockResolvedValue([]), delete: jest.fn().mockResolvedValue({}), update: jest.fn().mockResolvedValue({}) };
    schoolDao = { getOne: jest.fn().mockResolvedValue({ isDeleted: false }) };
    UserDao.mockImplementation(() => dao);
    SchoolDao.mockImplementation(() => schoolDao);
    manager = new UserManager();
    AuditLog.create.mockResolvedValue({ _id: "audit" });
  });

  describe("bulkDelete", () => {
    it("soft deletes each user, fails missing users alone, writes one audit entry", async () => {
      dao.getByIds.mockResolvedValue([teacher("u1")]);
      const result = await manager.bulkDelete(["u1", "gone"], actor);
      expect(dao.delete).toHaveBeenCalledTimes(1);
      expect(dao.delete).toHaveBeenCalledWith("u1");
      expect(result.updated).toBe(1);
      expect(result.failed.map((f) => f.userId)).toEqual(["gone"]);
      expect(AuditLog.create).toHaveBeenCalledTimes(1);
      expect(AuditLog.create).toHaveBeenCalledWith(expect.objectContaining({ eventType: "Teachers Delete", status: "success", metadata: { processedRows: 2, affectedIds: ["u1"] } }));
    });

    it("blocks the own account even when the id is written in upper case", async () => {
      const result = await manager.bulkDelete([OWN_ID.toUpperCase()], actor);
      expect(dao.delete).not.toHaveBeenCalled();
      expect(result.failed[0].message).toMatch(/own account/);
    });

    it("treats two spellings of one id as one user", async () => {
      dao.getByIds.mockResolvedValue([teacher("abcdefabcdefabcdefabcdef")]);
      const result = await manager.bulkDelete(["abcdefabcdefabcdefabcdef", "ABCDEFABCDEFABCDEFABCDEF"], actor);
      expect(dao.delete).toHaveBeenCalledTimes(1);
      expect(result.updated).toBe(1);
    });

    it("fails a user that is not a teacher", async () => {
      dao.getByIds.mockResolvedValue([{ ...teacher("u1"), profiles: { admin: {} } }]);
      const result = await manager.bulkDelete(["u1"], actor);
      expect(dao.delete).not.toHaveBeenCalled();
      expect(result.failed[0].message).toMatch(/not a teacher/);
    });

    it("fails a user that is already deleted", async () => {
      dao.getByIds.mockResolvedValue([teacher("u1", { isDeleted: true })]);
      const result = await manager.bulkDelete(["u1"], actor);
      expect(dao.delete).not.toHaveBeenCalled();
      expect(result.failed[0].message).toMatch(/already deleted/);
    });

    it("blocks a user outside the caller scope and deletes one inside it", async () => {
      School.findById.mockImplementation((id) => ({ lean: async () => ({ state: id === "school-in" ? "KA" : "TN" }) }));
      dao.getByIds.mockResolvedValue([
        teacher("in", { roles: [{ _id: "r1", role: { scopeType: "SCHOOL" }, dep: "school-in" }] }),
        teacher("out", { roles: [{ _id: "r2", role: { scopeType: "SCHOOL" }, dep: "school-out" }] }),
      ]);
      const result = await manager.bulkDelete(["in", "out"], stateActor(["user.delete"]));
      expect(dao.delete.mock.calls).toEqual([["in"]]);
      expect(result.failed.map((f) => f.userId)).toEqual(["out"]);
    });

    it("blocks a caller who holds only user.edit", async () => {
      School.findById.mockReturnValue({ lean: async () => ({ state: "KA" }) });
      dao.getByIds.mockResolvedValue([teacher("u1")]);
      const result = await manager.bulkDelete(["u1"], stateActor(["user.edit"]));
      expect(dao.delete).not.toHaveBeenCalled();
      expect(result.failed[0].message).toMatch(/No user in your scope/);
      expect(AuditLog.create).toHaveBeenCalledWith(expect.objectContaining({ status: "failure" }));
    });

    it("accepts 500 users and rejects 501", async () => {
      dao.getByIds.mockResolvedValue([]);
      const ids = (n) => Array.from({ length: n }, (_, i) => i.toString(16).padStart(24, "0"));
      await expect(manager.bulkDelete(ids(500), actor)).resolves.toMatchObject({ updated: 0 });
      await expect(manager.bulkDelete(ids(501), actor)).rejects.toMatchObject({ statusCode: 400 });
    });
  });

  describe("bulkEdit", () => {
    it("moves school through update() and keeps the same role", async () => {
      dao.getByIds.mockResolvedValue([teacher("u1")]);
      manager.update = jest.fn().mockResolvedValue({ success: true });
      const result = await manager.bulkEdit(["u1"], { schoolId: "s2" }, actor);
      expect(manager.update).toHaveBeenCalledWith("u1", { roles: [{ _id: "au1", roleId: "std", dep: "s2" }] }, actor);
      expect(result.updated).toBe(1);
      expect(AuditLog.create).toHaveBeenCalledWith(expect.objectContaining({ eventType: "Teachers Edit" }));
    });

    it("fails a school move when update() rejects, returns success:false, or the user is not a one-school teacher", async () => {
      dao.getByIds.mockResolvedValue([
        teacher("u1"),
        teacher("u2"),
        { ...teacher("u3"), profiles: { admin: {} } },
        teacher("u4", { roles: [{ _id: "r", role: { _id: "std" }, dep: "s2" }] }),
      ]);
      manager.update = jest.fn().mockRejectedValueOnce(new AppError("User is outside your scope", 403)).mockResolvedValueOnce({ success: false, message: "User not found" });
      const result = await manager.bulkEdit(["u1", "u2", "u3", "u4"], { schoolId: "s2" }, actor);
      expect(result.failed.map((f) => f.message)).toEqual([
        "User is outside your scope",
        "User not found",
        expect.stringMatching(/not a teacher/),
        expect.stringMatching(/already at this school/),
      ]);
      expect(result.updated).toBe(0);
      expect(manager.update).toHaveBeenCalledTimes(2);
    });

    it("sets status only when it changes and fails a no-op user", async () => {
      dao.getByIds.mockResolvedValue([teacher("u1", { isDeleted: true }), teacher("u2")]);
      const result = await manager.bulkEdit(["u1", "u2"], { isActive: true }, actor);
      expect(dao.update.mock.calls).toEqual([["u1", { isDeleted: false }]]);
      expect(result.failed).toEqual([expect.objectContaining({ userId: "u2", message: expect.stringMatching(/already active/) })]);
    });

    it("deactivates an active user", async () => {
      dao.getByIds.mockResolvedValue([teacher("u1")]);
      await manager.bulkEdit(["u1"], { isActive: false }, actor);
      expect(dao.update).toHaveBeenCalledWith("u1", { isDeleted: true });
    });

    it("refuses to activate a teacher whose school is deactivated", async () => {
      dao.getByIds.mockResolvedValue([teacher("u1", { isDeleted: true })]);
      schoolDao.getOne.mockResolvedValue({ isDeleted: true });
      const result = await manager.bulkEdit(["u1"], { isActive: true }, actor);
      expect(dao.update).not.toHaveBeenCalled();
      expect(result.failed[0].message).toMatch(/school is deactivated/);
    });

    it("writes nothing when the status check fails before the school move", async () => {
      dao.getByIds.mockResolvedValue([teacher("u1", { isDeleted: true })]);
      schoolDao.getOne.mockResolvedValue({ isDeleted: true });
      manager.update = jest.fn();
      await manager.bulkEdit(["u1"], { schoolId: "s2", isActive: true }, actor);
      expect(manager.update).not.toHaveBeenCalled();
    });

    it("needs user.delete scope for a status change", async () => {
      School.findById.mockReturnValue({ lean: async () => ({ state: "KA" }) });
      dao.getByIds.mockResolvedValue([teacher("u1")]);
      const result = await manager.bulkEdit(["u1"], { isActive: false }, stateActor(["user.edit"]));
      expect(dao.update).not.toHaveBeenCalled();
      expect(result.failed[0].message).toMatch(/No user in your scope/);
    });

    it("moves school then status when both change", async () => {
      dao.getByIds.mockResolvedValue([teacher("u1", { isDeleted: true })]);
      schoolDao.getOne.mockResolvedValue({ isDeleted: false });
      manager.update = jest.fn().mockResolvedValue({ success: true });
      const result = await manager.bulkEdit(["u1"], { schoolId: "S2".padEnd(24, "0"), isActive: true }, actor);
      expect(manager.update.mock.calls[0][1].roles[0].dep).toBe("s2".padEnd(24, "0"));
      expect(manager.update.mock.calls[0][1].isDeleted).toBeUndefined();
      expect(dao.update).toHaveBeenCalledWith("u1", { isDeleted: false });
      expect(schoolDao.getOne).toHaveBeenCalledTimes(1);
      expect(result.updated).toBe(1);
    });

    it("applies the status without a school move when the teacher is already at the target school", async () => {
      dao.getByIds.mockResolvedValue([teacher("u1", { isDeleted: true })]);
      manager.update = jest.fn();
      const result = await manager.bulkEdit(["u1"], { schoolId: "school-u1", isActive: true }, actor);
      expect(manager.update).not.toHaveBeenCalled();
      expect(dao.update).toHaveBeenCalledWith("u1", { isDeleted: false });
      expect(result.updated).toBe(1);
    });

    it("refuses to activate a teacher into a deactivated target school", async () => {
      dao.getByIds.mockResolvedValue([teacher("u1", { isDeleted: true })]);
      schoolDao.getOne.mockResolvedValue({ isDeleted: true });
      manager.update = jest.fn();
      const result = await manager.bulkEdit(["u1"], { schoolId: "d".repeat(24), isActive: true }, actor);
      expect(schoolDao.getOne).toHaveBeenCalledWith({ _id: "d".repeat(24) });
      expect(manager.update).not.toHaveBeenCalled();
      expect(result.failed[0].message).toMatch(/school is deactivated/);
    });

    it("refuses a school-only move into a deactivated school", async () => {
      dao.getByIds.mockResolvedValue([teacher("u1")]);
      schoolDao.getOne.mockResolvedValue({ isDeleted: true });
      manager.update = jest.fn();
      const result = await manager.bulkEdit(["u1"], { schoolId: "d".repeat(24) }, actor);
      expect(schoolDao.getOne).toHaveBeenCalledWith({ _id: "d".repeat(24) });
      expect(manager.update).not.toHaveBeenCalled();
      expect(result.failed[0].message).toMatch(/school is deactivated/);
    });

    it("fails a school move when the selected school does not exist", async () => {
      dao.getByIds.mockResolvedValue([teacher("u1")]);
      schoolDao.getOne.mockResolvedValue(null);
      manager.update = jest.fn();
      const result = await manager.bulkEdit(["u1"], { schoolId: "e".repeat(24) }, actor);
      expect(schoolDao.getOne).toHaveBeenCalledWith({ _id: "e".repeat(24) });
      expect(manager.update).not.toHaveBeenCalled();
      expect(result.failed[0].message).toMatch(/school does not exist/);
    });

    it("fails activate when the teacher's school document is missing", async () => {
      dao.getByIds.mockResolvedValue([teacher("u1", { isDeleted: true })]);
      schoolDao.getOne.mockResolvedValue(null);
      const result = await manager.bulkEdit(["u1"], { isActive: true }, actor);
      expect(dao.update).not.toHaveBeenCalled();
      expect(result.failed[0].message).toMatch(/school does not exist/);
    });

    it("checks the actor scope before revealing that a target school is deactivated", async () => {
      School.findById.mockReturnValue({ lean: async () => ({ state: "KA" }) });
      dao.getByIds.mockResolvedValue([teacher("u1")]);
      schoolDao.getOne.mockResolvedValue({ isDeleted: true, state: "TN" });
      manager.update = jest.fn();
      const result = await manager.bulkEdit(["u1"], { schoolId: "f".repeat(24) }, stateActor(["user.edit", "role.assign", "user.delete"]));
      expect(manager.update).not.toHaveBeenCalled();
      expect(result.failed[0].message).toMatch(/own scope/);
      expect(result.failed[0].message).not.toMatch(/deactivated/);
    });

    it("fails a teacher with two roles on a school move", async () => {
      dao.getByIds.mockResolvedValue([teacher("u1", { roles: [{ _id: "r1", role: { _id: "a" }, dep: "x" }, { _id: "r2", role: { _id: "b" }, dep: "y" }] })]);
      const result = await manager.bulkEdit(["u1"], { schoolId: "c".repeat(24) }, actor);
      expect(result.failed[0].message).toMatch(/exactly one school role/);
    });

    it("hides the cause of an unexpected error", async () => {
      dao.getByIds.mockResolvedValue([teacher("u1")]);
      dao.delete.mockRejectedValue(new Error("db down"));
      const result = await manager.bulkDelete(["u1"], actor);
      expect(result.failed[0].message).toMatch(/could not change this user/);
      expect(result.failed[0].message).not.toMatch(/db down/);
    });
  });
});
