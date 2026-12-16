const { evaluateGrant, mayCopy, grantState } = require("../../../helper/share.access");

const NOW = new Date("2026-12-15T10:00:00Z");
const item = { _id: "i1", teacherId: "t1", kind: "explanation", status: "approved", deletedAt: null };
const base = { savedItemId: "i1", teacherId: "t1", schoolId: "s1", access: "view", revokedAt: null, expiresAt: null, granteeTeacherIds: [] };
const grant = (over) => ({ ...base, ...over });

describe("evaluateGrant", () => {
  it("private grants nobody", () => {
    expect(evaluateGrant(grant({ audience: "private" }), item, { userId: "t2", schoolId: "s1" }, NOW)).toEqual({ allowed: false, reason: "private" });
  });

  it("a link works only for a holder of the token, never for a signed-in reader by id", () => {
    const g = grant({ audience: "link" });
    expect(evaluateGrant(g, item, { viaToken: true }, NOW).allowed).toBe(true);
    expect(evaluateGrant(g, item, { userId: "t2", schoolId: "s1" }, NOW)).toEqual({ allowed: false, reason: "needs_link" });
  });

  it("school audience needs the same school as the GRANT, not any school", () => {
    const g = grant({ audience: "school" });
    expect(evaluateGrant(g, item, { userId: "t2", schoolId: "s1" }, NOW).allowed).toBe(true);
    expect(evaluateGrant(g, item, { userId: "t9", schoolId: "s2" }, NOW)).toEqual({ allowed: false, reason: "other_school" });
    expect(evaluateGrant(g, item, { userId: "t9" }, NOW).allowed).toBe(false);
  });

  it("named people: only the listed teachers, only inside the grant's school", () => {
    const g = grant({ audience: "named", granteeTeacherIds: ["t2"] });
    expect(evaluateGrant(g, item, { userId: "t2", schoolId: "s1" }, NOW).allowed).toBe(true);
    expect(evaluateGrant(g, item, { userId: "t3", schoolId: "s1" }, NOW)).toEqual({ allowed: false, reason: "not_grantee" });
    expect(evaluateGrant(g, item, { userId: "t2", schoolId: "s2" }, NOW)).toEqual({ allowed: false, reason: "other_school" });
  });

  it("a revoked grant fails at once, whatever the audience", () => {
    for (const audience of ["link", "school", "named"]) {
      const g = grant({ audience, granteeTeacherIds: ["t2"], revokedAt: new Date("2026-12-15T09:59:59Z") });
      const viewer = audience === "link" ? { viaToken: true } : { userId: "t2", schoolId: "s1" };
      expect(evaluateGrant(g, item, viewer, NOW)).toEqual({ allowed: false, reason: "revoked" });
    }
  });

  it("an expired grant fails on the very next read, and the boundary counts as expired", () => {
    const g = grant({ audience: "link", expiresAt: NOW });
    expect(evaluateGrant(g, item, { viaToken: true }, NOW)).toEqual({ allowed: false, reason: "expired" });
    expect(evaluateGrant(g, item, { viaToken: true }, new Date(NOW.getTime() - 1)).allowed).toBe(true);
  });

  it("a deleted, unapproved or non-artefact item is not served even with a live grant", () => {
    const g = grant({ audience: "link" });
    expect(evaluateGrant(g, { ...item, deletedAt: NOW }, { viaToken: true }, NOW).reason).toBe("item_unavailable");
    expect(evaluateGrant(g, null, { viaToken: true }, NOW).reason).toBe("item_unavailable");
    expect(evaluateGrant(g, { ...item, status: "draft" }, { viaToken: true }, NOW).reason).toBe("not_approved");
    for (const kind of ["plan", "check", "gap", "outcome", "note", "class_record", "lesson-plan"]) {
      expect(evaluateGrant(g, { ...item, kind }, { viaToken: true }, NOW).reason).toBe("not_shareable");
    }
  });

  it("a grant never reads another item or another owner's item", () => {
    const g = grant({ audience: "link" });
    expect(evaluateGrant(g, { ...item, _id: "i2" }, { viaToken: true }, NOW).reason).toBe("wrong_item");
    expect(evaluateGrant(g, { ...item, teacherId: "t9" }, { viaToken: true }, NOW).reason).toBe("wrong_owner");
  });

  it("no grant, no access", () => {
    expect(evaluateGrant(null, item, { viaToken: true }, NOW).reason).toBe("no_grant");
  });
});

describe("mayCopy / grantState", () => {
  it("only a copy grant allows a copy", () => {
    expect(mayCopy({ allowed: true, access: "copy" })).toBe(true);
    expect(mayCopy({ allowed: true, access: "view" })).toBe(false);
    expect(mayCopy({ allowed: false, access: "copy" })).toBe(false);
  });
  it("names the state without any reader data", () => {
    expect(grantState(grant({}), NOW)).toBe("active");
    expect(grantState(grant({ revokedAt: NOW }), NOW)).toBe("revoked");
    expect(grantState(grant({ expiresAt: NOW }), NOW)).toBe("expired");
  });
});
