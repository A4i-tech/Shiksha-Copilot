const request = require("supertest");

jest.mock("../../../middlewares/auth", () => require("../../support/saved.work.auth.mock"));
jest.mock("../../../services/azure.blob.service", () => ({
  putUpload: jest.fn(async (name) => name),
  getUploadReadUrl: jest.fn(async (name) => ({ url: `https://blob.test/${name}?sas=1`, expiresAt: new Date(Date.now() + 600000) })),
  deleteUpload: jest.fn(async () => {}),
}));
const blob = require("../../../services/azure.blob.service");
const env = require("../../support/saved.work.env");

let app;
const api = {
  get: (who, url) => request(app).get(url).set("x-user", who),
  post: (who, url, body) => request(app).post(url).set("x-user", who).send(body),
  patch: (who, url, body) => request(app).patch(url).set("x-user", who).send(body),
  del: (who, url) => request(app).delete(url).set("x-user", who),
};
const save = async (who, over) => (await api.post(who, "/api/saved-items", env.artefact(over))).body.data.item;

const JPG = Buffer.concat([Buffer.from("ffd8ffe0", "hex"), Buffer.alloc(200, 7)]);
const upload = (who, fields = {}, buf = JPG, type = "image/jpeg") => {
  let r = request(app).post("/api/saved-items/uploads").set("x-user", who).attach("file", buf, { filename: "map.jpg", contentType: type });
  for (const [k, v] of Object.entries({ title: "Concept map", sectionId: "sec-8b", sectionLabel: "8B", ...fields })) r = r.field(k, v);
  return r;
};

beforeAll(async () => { app = await env.start(); });
afterAll(() => env.stop());
beforeEach(async () => { await env.reset(); jest.clearAllMocks(); delete process.env.SAVED_WORK_MAX_ITEMS; });

describe("promote an approved artefact (journey-ai, as the teacher)", () => {
  it("creates once and updates the same row on a repeat (idempotent by source)", async () => {
    const body = env.artefact({ source: { type: "approval", id: "x1" } });
    const a = await api.post("lakshmi", "/api/saved-items", body);
    const b = await api.post("lakshmi", "/api/saved-items", { ...body, title: "Pressure v2" });
    expect(a.status).toBe(201);
    expect(b.status).toBe(200);
    expect(b.body.data.item.id).toBe(a.body.data.item.id);
    expect((await api.get("lakshmi", "/api/saved-items")).body.data.total).toBe(1);
  });

  it("scopes by the verified caller: school and teacher are never read from the body", async () => {
    const res = await api.post("lakshmi", "/api/saved-items", { ...env.artefact(), schoolId: "school-2", teacherId: env.USERS.other.id, tenantId: "t" });
    expect(res.status).toBe(400);
    const ok = await save("lakshmi");
    const mine = await api.get("lakshmi", `/api/saved-items/${ok.id}`);
    expect(mine.status).toBe(200);
    expect((await api.get("other", `/api/saved-items/${ok.id}`)).status).toBe(404);
  });

  it("keeps a teacher's rename when the agent refreshes the item", async () => {
    const body = env.artefact({ source: { type: "approval", id: "x2" } });
    const { id } = (await api.post("lakshmi", "/api/saved-items", body)).body.data.item;
    await api.patch("lakshmi", `/api/saved-items/${id}`, { title: "My name" });
    await api.post("lakshmi", "/api/saved-items", { ...body, title: "Agent name", status: "approved" });
    expect((await api.get("lakshmi", `/api/saved-items/${id}`)).body.data.title).toBe("My name");
  });

  it("a re-promote keeps the stored status and blocks when the payload omits them", async () => {
    const body = env.artefact({ source: { type: "approval", id: "x4" }, status: "approved" });
    const { id } = (await api.post("lakshmi", "/api/saved-items", body)).body.data.item;
    const { status, blocks, ...bare } = body;
    await api.post("lakshmi", "/api/saved-items", { ...bare, title: "Pressure v2" });
    const row = (await api.get("lakshmi", `/api/saved-items/${id}`)).body.data;
    expect(row.status).toBe("approved");
    expect(row.blocks.length).toBe(blocks.length);
  });

  it("a soft-deleted row is left alone", async () => {
    const body = env.artefact({ source: { type: "approval", id: "x3" } });
    const { id } = (await api.post("lakshmi", "/api/saved-items", body)).body.data.item;
    await api.del("lakshmi", `/api/saved-items/${id}`);
    const again = await api.post("lakshmi", "/api/saved-items", { ...body, title: "Revived?" });
    expect(again.body.data.skipped).toBe("deleted");
  });
});

describe("a class record can never be saved, so never shared (every kind and source)", () => {
  it.each(["plan", "check", "gap", "outcome", "note", "follow_up", "class_record", "lesson-plan", "diary", "upload", "bogus"])("refuses kind %s with 422", async (kind) => {
    const res = await api.post("lakshmi", "/api/saved-items", env.artefact({ kind }));
    expect(res.status).toBe(422);
  });
  it.each(["ClassRecordEntry", "ClassRecord", "WorkspaceEntry", "TeacherLessonPlan"])("refuses source %s with 422", async (type) => {
    expect((await api.post("lakshmi", "/api/saved-items", env.artefact({ source: { type, id: "e1" } }))).status).toBe(422);
  });
  it("an upload is never created through the promote route", async () => {
    expect((await api.post("lakshmi", "/api/saved-items", env.artefact({ kind: "upload" }))).status).toBe(422);
  });
});

describe("list, search, sort, filter", () => {
  beforeEach(async () => {
    await save("lakshmi", { title: "Sort the picture cards", kind: "activity", subtype: "pairs", blocks: [{ type: "paragraph", text: { en: "a sharp knife cuts better" } }] });
    await save("lakshmi", { title: "Slip test: pressure", kind: "question-set", status: "draft", blocks: [{ type: "paragraph", text: { en: "why does a knife cut?" } }] });
    await save("lakshmi", { title: "Apple explanation", sectionId: "sec-8a", sectionLabel: "8A" });
    await save("ravi", { title: "Ravi's item" });
  });

  it("lists only her own items, with kind and section facets", async () => {
    const res = (await api.get("lakshmi", "/api/saved-items")).body.data;
    expect(res.total).toBe(3);
    expect(res.facets.kind).toEqual(expect.arrayContaining([{ value: "activity", count: 1 }]));
    expect(res.facets.section.map((s) => s.label).sort()).toEqual(["8A", "8B"]);
    expect(JSON.stringify(res)).not.toMatch(/Ravi/);
  });
  it("finds words inside items, with a snippet, regex-safe", async () => {
    const hit = (await api.get("lakshmi", "/api/saved-items?q=knife")).body.data;
    expect(hit.total).toBe(2);
    expect(hit.items.every((i) => /knife/.test(i.snippet))).toBe(true);
    expect((await api.get("lakshmi", "/api/saved-items?q=zzzz")).body.data.items).toEqual([]);
    expect((await api.get("lakshmi", "/api/saved-items?q=.*")).body.data.total).toBe(0);
  });
  it("finds a Telugu word", async () => {
    expect((await api.get("lakshmi", `/api/saved-items?q=${encodeURIComponent("ఒత్తిడి")}`)).body.data.total).toBe(1);
  });
  it("filters by kind, section and status, and sorts", async () => {
    expect((await api.get("lakshmi", "/api/saved-items?kind=activity,question-set")).body.data.total).toBe(2);
    expect((await api.get("lakshmi", "/api/saved-items?sectionId=sec-8a")).body.data.total).toBe(1);
    expect((await api.get("lakshmi", "/api/saved-items?status=draft")).body.data.total).toBe(1);
    const names = (await api.get("lakshmi", "/api/saved-items?sort=name")).body.data.items.map((i) => i.title);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
    const oldest = (await api.get("lakshmi", "/api/saved-items?sort=oldest")).body.data.items;
    const newest = (await api.get("lakshmi", "/api/saved-items?sort=newest")).body.data.items;
    expect(oldest[0].id).toBe(newest[newest.length - 1].id);
  });
  it("rejects a bad query", async () => {
    expect((await api.get("lakshmi", "/api/saved-items?limit=500")).status).toBe(400);
    expect((await api.get("lakshmi", "/api/saved-items?kind=plan")).status).toBe(400);
    expect((await api.get("lakshmi", "/api/saved-items?teacherId=x")).status).toBe(400);
  });
});

describe("rename, move, delete and undo", () => {
  it("patches only what is allowed", async () => {
    const it = await save("lakshmi");
    expect((await api.patch("lakshmi", `/api/saved-items/${it.id}`, { status: "approved" })).status).toBe(400);
    expect((await api.patch("lakshmi", `/api/saved-items/${it.id}`, { agentCanUse: true })).status).toBe(400); // not an upload
    const r = await api.patch("lakshmi", `/api/saved-items/${it.id}`, { title: "New", sectionId: "sec-8a", sectionLabel: "8A" });
    expect(r.body.data.title).toBe("New");
    expect(r.body.data.section).toEqual({ id: "sec-8a", label: "8A" });
  });
  it("another teacher's patch and delete are 404", async () => {
    const it = await save("lakshmi");
    expect((await api.patch("ravi", `/api/saved-items/${it.id}`, { title: "x" })).status).toBe(404);
    expect((await api.del("ravi", `/api/saved-items/${it.id}`)).status).toBe(404);
    expect((await api.get("ravi", "/api/saved-items/not-an-id")).status).toBe(404);
  });
  it("delete, then undo inside 10 seconds, but not after", async () => {
    const it = await save("lakshmi");
    const d = await api.del("lakshmi", `/api/saved-items/${it.id}`);
    expect(d.body.data).toMatchObject({ linksTurnedOff: 0, filesCannotBeRecalled: true });
    expect((await api.get("lakshmi", `/api/saved-items/${it.id}`)).status).toBe(404);
    expect((await api.post("lakshmi", `/api/saved-items/${it.id}/restore`)).status).toBe(200);
    await api.del("lakshmi", `/api/saved-items/${it.id}`);
    jest.useFakeTimers({ now: Date.now() + 11000, doNotFake: ["setImmediate", "nextTick", "setTimeout", "setInterval", "queueMicrotask"] });
    const late = await api.post("lakshmi", `/api/saved-items/${it.id}/restore`);
    jest.useRealTimers();
    expect(late.status).toBe(404);
  });
});

describe("uploads: the teacher's own, kept next to generated items", () => {
  it("stores a photo under {tenant}/{teacher}/{section}/uploads and lists it with the generated items", async () => {
    await save("lakshmi");
    const res = await upload("lakshmi", { uploadKind: "concept-map", agentCanUse: "true" });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ kind: "upload", status: "approved", origin: "teacher_upload", upload: { mimeType: "image/jpeg", uploadKind: "concept-map", agentCanUse: true } });
    const name = blob.putUpload.mock.calls[0][0];
    expect(name).toMatch(new RegExp(`^shiksha/${env.USERS.lakshmi.id}/sec-8b/uploads/[0-9a-f-]{36}\\.jpg$`));
    const list = (await api.get("lakshmi", "/api/saved-items")).body.data;
    expect(list.items.map((i) => i.kind).sort()).toEqual(["explanation", "upload"]);
  });
  it("is not agent-readable unless ticked (default off), and the blob name never appears in a response", async () => {
    const res = await upload("lakshmi");
    expect(res.body.data.upload.agentCanUse).toBe(false);
    expect(JSON.stringify(res.body)).not.toMatch(/teacher-uploads|blobName|\.blob\.|sas=/);
  });
  it("rejects a renamed executable, a missing title, a foreign-looking section", async () => {
    expect((await upload("lakshmi", {}, Buffer.from("MZ exe bytes"), "image/jpeg")).status).toBe(400);
    expect((await upload("lakshmi", { title: "" })).status).toBe(400);
    expect((await upload("lakshmi", { sectionId: "../x" })).status).toBe(400);
    expect(blob.putUpload).not.toHaveBeenCalled();
  });
  it("needs the upload permission", async () => {
    expect((await upload("viewer")).status).toBe(403);
  });
  it("answers 409 quota_exceeded past the item cap", async () => {
    process.env.SAVED_WORK_MAX_ITEMS = "1";
    expect((await upload("lakshmi")).status).toBe(201);
    const second = await upload("lakshmi");
    expect(second.status).toBe(409);
    expect(second.body.code).toBe("quota_exceeded");
  });
  it("deletes the blob it just wrote if the row cannot be saved", async () => {
    const SavedItem = require("../../../models/saved.item.model");
    const spy = jest.spyOn(SavedItem.prototype, "save").mockRejectedValueOnce(new Error("db down"));
    const res = await upload("lakshmi");
    spy.mockRestore();
    expect(res.status).toBe(500);
    expect(blob.deleteUpload).toHaveBeenCalledWith(blob.putUpload.mock.calls[0][0]);
  });
  it("gives the owner a 10-minute read link, and nobody else", async () => {
    const id = (await upload("lakshmi")).body.data.id;
    const mine = await api.get("lakshmi", `/api/saved-items/${id}/file`);
    expect(mine.status).toBe(200);
    expect(mine.body.data.url).toContain("sas=1");
    expect((await api.get("ravi", `/api/saved-items/${id}/file`)).status).toBe(404);
  });
  it("the agent can never change an upload: promoting over it is refused", async () => {
    const up = (await upload("lakshmi")).body.data;
    expect((await api.post("lakshmi", "/api/saved-items", env.artefact({ kind: "upload" }))).status).toBe(422);
    expect((await api.patch("lakshmi", `/api/saved-items/${up.id}`, { agentCanUse: true })).status).toBe(200); // the teacher's own setting
  });
});

describe("what the agent may read", () => {
  it("lists only uploads the teacher ticked, and nothing else", async () => {
    await upload("lakshmi", { title: "Private map" });
    await upload("lakshmi", { title: "Shared with the agent", agentCanUse: "true" });
    await save("lakshmi");
    const res = (await api.get("lakshmi", "/api/saved-items?agentCanUse=true")).body.data;
    expect(res.items.map((i) => i.title)).toEqual(["Shared with the agent"]);
  });
});

describe("retention and purge", () => {
  it("is set at creation and carried; purge removes past-undo and past-retention rows, and survives one failure", async () => {
    const SavedItem = require("../../../models/saved.item.model");
    const mgr = require("../../../managers/saved.item.manager");
    const a = await save("lakshmi", { retention: { policy: "days", expiresAt: new Date(Date.now() - 1000).toISOString() } });
    expect(a.retention.policy).toBe("days");
    const b = await save("lakshmi");
    await api.del("lakshmi", `/api/saved-items/${b.id}`);
    await SavedItem.updateOne({ _id: b.id }, { deletedAt: new Date(Date.now() - 25 * 3600 * 1000) });
    const up = (await upload("lakshmi")).body.data;
    await SavedItem.updateOne({ _id: up.id }, { deletedAt: new Date(Date.now() - 25 * 3600 * 1000) });
    blob.deleteUpload.mockRejectedValueOnce(new Error("storage down"));
    const result = await mgr.purge();
    expect(result.failed).toBe(1); // the upload's blob failed; the others were still cleaned
    expect(result.purged).toBe(2);
    const again = await mgr.purge();
    expect(again).toEqual({ purged: 1, failed: 0 });
  });
});

describe("config and permissions", () => {
  it("reports flags, limits and the layout tenant; no token or secret", async () => {
    process.env.FEATURE_SHARE_ENABLED = "true";
    const res = await api.get("lakshmi", "/api/saved-items/config");
    expect(res.body.data).toMatchObject({ share: { enabled: true, whatsapp: false, linkTtlDays: 180 }, deleteUndoSeconds: 10, tenant: "shiksha" });
    delete process.env.FEATURE_SHARE_ENABLED;
  });
  it("needs a signed-in teacher with the journey permission", async () => {
    expect((await request(app).get("/api/saved-items")).status).toBe(401);
    expect((await api.get("nobody", "/api/saved-items")).status).toBe(401);
  });
});
