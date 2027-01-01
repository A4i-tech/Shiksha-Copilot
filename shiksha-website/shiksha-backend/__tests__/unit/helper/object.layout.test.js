const { uploadBlobName, isUploadBlobName, blobBelongsTo } = require("../../../helper/object.layout");

const T = "665f1c2a3b4d5e6f7a8b9c0d";
const OLD = process.env.JOURNEY_TENANT_ID;
afterEach(() => { if (OLD === undefined) delete process.env.JOURNEY_TENANT_ID; else process.env.JOURNEY_TENANT_ID = OLD; });

describe("object layout {tenant}/{teacher}/{section}/...", () => {
  it("builds the same prefix journey-ai uses, from server values only", () => {
    delete process.env.JOURNEY_TENANT_ID;
    const name = uploadBlobName({ teacherId: T, sectionId: "sec-8b", ext: "pdf", id: "11111111-1111-1111-1111-111111111111" });
    expect(name).toBe(`shiksha/${T}/sec-8b/uploads/11111111-1111-1111-1111-111111111111.pdf`);
    expect(isUploadBlobName(name)).toBe(true);
  });

  it("takes the tenant from JOURNEY_TENANT_ID", () => {
    process.env.JOURNEY_TENANT_ID = "seeds";
    expect(uploadBlobName({ teacherId: T, sectionId: "sec-8b", ext: "jpg" }).startsWith(`seeds/${T}/sec-8b/uploads/`)).toBe(true);
  });

  it("maps ':' in a section id to '_' like journey-ai does", () => {
    expect(uploadBlobName({ teacherId: T, sectionId: "a:b", ext: "png" })).toContain("/a_b/uploads/");
  });

  it.each([["../x"], ["a/b"], [""], ["a b"], [".."], ["x".repeat(81)]])("refuses a section that could escape the prefix: %j", (sectionId) => {
    expect(() => uploadBlobName({ teacherId: T, sectionId, ext: "pdf" })).toThrow(/Invalid object path part/);
  });

  it("refuses a bad teacher id and an extension that is not allowed", () => {
    expect(() => uploadBlobName({ teacherId: "../..", sectionId: "s", ext: "pdf" })).toThrow();
    expect(() => uploadBlobName({ teacherId: T, sectionId: "s", ext: "exe" })).toThrow(/extension/);
  });

  it("recognises only names it generated, and ownership by the teacher segment", () => {
    const name = uploadBlobName({ teacherId: T, sectionId: "s", ext: "pdf" });
    expect(blobBelongsTo(name, T)).toBe(true);
    expect(blobBelongsTo(name, "665f1c2a3b4d5e6f7a8b9c0e")).toBe(false);
    expect(isUploadBlobName("shiksha/x/../../etc/passwd")).toBe(false);
    expect(isUploadBlobName(`${T}_photo`)).toBe(false);
    expect(isUploadBlobName(null)).toBe(false);
  });
});
