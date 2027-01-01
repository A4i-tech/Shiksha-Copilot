const builtinRoles = require("../../../config/builtin_roles.json");
const { permissions } = require("../../../helper/permission.helper");

jest.mock("../../../models/role.model", () => ({ updateMany: jest.fn().mockResolvedValue({}) }));
const Role = require("../../../models/role.model");
const grantSavedWorkPermissions = require("../../../migrations/saved-work-permissions");

describe("saved-work permissions", () => {
  it("are declared with SCHOOL scope, so getRolePermissions keeps them", () => {
    for (const name of ["saved-work.share", "saved-work.upload"]) {
      expect(permissions.find((p) => p.name === name)?.scopes).toEqual(["SCHOOL"]);
    }
  });
  it("Teacher and Power Teacher have both; nobody else was changed", () => {
    for (const id of grantSavedWorkPermissions.TEACHER_ROLE_IDS) {
      const role = builtinRoles.find((r) => String(r._id) === id);
      expect(role.permissions).toEqual(expect.arrayContaining(["saved-work.share", "saved-work.upload", "agentic.journey.use"]));
    }
    expect(builtinRoles.filter((r) => (r.permissions ?? []).includes("saved-work.share"))).toHaveLength(2);
  });
  it("the migration adds with $addToSet, so a re-run is a no-op", async () => {
    await grantSavedWorkPermissions();
    await grantSavedWorkPermissions();
    expect(Role.updateMany).toHaveBeenCalledWith(
      { _id: { $in: grantSavedWorkPermissions.TEACHER_ROLE_IDS }, isDeleted: false },
      { $addToSet: { permissions: { $each: ["saved-work.share", "saved-work.upload"] } } }
    );
  });
});
