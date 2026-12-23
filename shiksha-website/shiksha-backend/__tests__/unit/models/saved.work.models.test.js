const mongoose = require("mongoose");
const SavedItem = require("../../../models/saved.item.model");
const ShareGrant = require("../../../models/share.grant.model");

const oid = () => new mongoose.Types.ObjectId();
const item = (over = {}) => new SavedItem({ schoolId: "s1", teacherId: oid(), sectionId: "sec-8b", kind: "explanation", title: "Pressure", origin: "agent", ...over });

describe("SavedItem", () => {
  it("accepts a minimal artefact", () => expect(item().validateSync()).toBeUndefined());

  it("keeps school, teacher, retention; has no tenantId", () => {
    const paths = Object.keys(SavedItem.schema.paths);
    expect(paths).toEqual(expect.arrayContaining(["schoolId", "teacherId", "retention"]));
    expect(Object.keys(SavedItem.schema.path("retention").schema.paths)).toEqual(expect.arrayContaining(["policy", "expiresAt"]));
    expect(paths.some((p) => /tenant/i.test(p))).toBe(false);
    expect(item().retention.policy).toBe("until_deleted");
  });

  it.each(["plan", "check", "gap", "outcome", "note", "class_record", "lesson-plan"])("cannot hold a class record or lesson plan: kind %s", (kind) => {
    expect(item({ kind }).validateSync().errors.kind).toBeDefined();
  });

  it("requires school, teacher, section, title and origin", () => {
    const err = new SavedItem({ kind: "activity" }).validateSync().errors;
    for (const f of ["schoolId", "teacherId", "sectionId", "title", "origin"]) expect(err[f]).toBeDefined();
  });

  it("limits the title to 120 and rejects a section that could escape an object path", () => {
    expect(item({ title: "x".repeat(121) }).validateSync().errors.title).toBeDefined();
    expect(item({ sectionId: "../x" }).validateSync().errors.sectionId).toBeDefined();
  });

  it("an upload is the teacher's own, approved, with file details and no blocks", () => {
    const upload = { blobName: "shiksha/a/b/uploads/x.pdf", mimeType: "application/pdf", sizeBytes: 3, sha256: "ab" };
    expect(item({ kind: "upload", origin: "teacher_upload", status: "approved", upload }).validateSync()).toBeUndefined();
    expect(item({ kind: "upload", origin: "agent", status: "approved", upload }).validateSync().errors.origin).toBeDefined();
    expect(item({ kind: "upload", origin: "teacher_upload", status: "draft", upload }).validateSync().errors.status).toBeDefined();
    expect(item({ kind: "upload", origin: "teacher_upload", status: "approved" }).validateSync().errors.upload).toBeDefined();
    expect(item({ kind: "upload", origin: "teacher_upload", status: "approved", upload, blocks: [{ type: "paragraph", text: { en: "x" } }] }).validateSync().errors.blocks).toBeDefined();
    expect(item({ origin: "agent", upload }).validateSync().errors.upload).toBeDefined();
  });

  it("an agent can never be the origin of an upload row; chapter identity is id plus path", () => {
    const paths = Object.keys(SavedItem.schema.paths);
    expect(paths).toEqual(expect.arrayContaining(["chapterId", "chapterPath", "packVersion"]));
  });
});

describe("ShareGrant", () => {
  const grant = (over = {}) => new ShareGrant({ savedItemId: oid(), schoolId: "s1", teacherId: oid(), ...over });

  it("is private and view-only by default", () => {
    const g = grant();
    expect(g.audience).toBe("private");
    expect(g.access).toBe("view");
    expect(g.validateSync()).toBeUndefined();
  });

  it("has no view, open, ip, user agent or reader path (no tracking of anyone)", () => {
    const paths = Object.keys(ShareGrant.schema.paths).join(" ").toLowerCase();
    for (const bad of ["view", "open", "ip", "useragent", "recipient", "reader", "count"]) expect(paths.split(/[ .]/)).not.toContain(bad);
    expect(paths).not.toMatch(/views|opened|recipient|useragent|viewcount/);
    expect(Object.keys(ShareGrant.schema.paths).some((p) => /tenant/i.test(p))).toBe(false);
  });

  it("a link needs a token hash, and only a link has one", () => {
    expect(grant({ audience: "link" }).validateSync().errors.tokenHash).toBeDefined();
    expect(grant({ audience: "link", tokenHash: "h" }).validateSync()).toBeUndefined();
    expect(grant({ audience: "school", tokenHash: "h" }).validateSync().errors.tokenHash).toBeDefined();
  });

  it("named people need teachers, and only named lists them", () => {
    expect(grant({ audience: "named" }).validateSync().errors.granteeTeacherIds).toBeDefined();
    expect(grant({ audience: "named", granteeTeacherIds: [oid()] }).validateSync()).toBeUndefined();
    expect(grant({ audience: "school", granteeTeacherIds: [oid()] }).validateSync().errors.granteeTeacherIds).toBeDefined();
  });

  it("rejects an unknown audience or access level", () => {
    expect(grant({ audience: "world" }).validateSync().errors.audience).toBeDefined();
    expect(grant({ access: "edit" }).validateSync().errors.access).toBeDefined();
  });
});
