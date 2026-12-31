const request = require("supertest");
const mongoose = require("mongoose");

jest.mock("../../../middlewares/auth", () => require("../../support/saved.work.auth.mock"));
jest.mock("../../../services/azure.blob.service", () => ({
  putUpload: jest.fn(async (name) => name),
  getUploadReadUrl: jest.fn(async (name) => ({ url: `https://blob.test/${name}?sas=1`, expiresAt: new Date(Date.now() + 600000) })),
  deleteUpload: jest.fn(async () => {}),
}));
const env = require("../../support/saved.work.env");
const ShareGrant = require("../../../models/share.grant.model");
const SavedItem = require("../../../models/saved.item.model");
const { looksLikeLoginToken } = require("../../../helper/share.token");

let app;
const seen = []; // every authenticated and public response body, for the R4 scan
const note = (res) => { seen.push(res.text ?? ""); return res; };
const api = {
  get: async (who, url) => note(await request(app).get(url).set("x-user", who)),
  post: async (who, url, body) => note(await request(app).post(url).set("x-user", who).send(body)),
  patch: async (who, url, body) => note(await request(app).patch(url).set("x-user", who).send(body)),
  pub: async (path) => note(await request(app).get(path)),
};
const U = env.USERS;
const tokenOf = (url) => url.split("/").pop();
const JPG = Buffer.concat([Buffer.from("ffd8ffe0", "hex"), Buffer.alloc(200, 7)]);

const saved = async (who = "lakshmi", over) => (await api.post(who, "/api/saved-items", env.artefact(over))).body.data.item;
const share = async (item, body, who = "lakshmi") => api.post(who, `/api/saved-items/${item.id}/shares`, body);
const link = async (over = {}) => {
  const item = await saved("lakshmi", over.item);
  const res = await share(item, { audience: "link", language: "both", ...over.share });
  return { item, grant: res.body.data, token: tokenOf(res.body.data.url), res };
};

beforeAll(async () => { app = await env.start(); });
afterAll(() => env.stop());
beforeEach(async () => { await env.reset(); jest.clearAllMocks(); process.env.FEATURE_SHARE_ENABLED = "true"; }); // reset() unsets every setting first, so a local .env cannot change the result
afterEach(() => { delete process.env.FEATURE_SHARE_ENABLED; delete process.env.PUBLIC_SHARE_BASE_URL; });

describe("creating a grant", () => {
  it("returns the link once: 22 chars, a capability URL, never a login token; only a SHA-256 is stored", async () => {
    const { res, token, grant } = await link();
    expect(res.status).toBe(201);
    expect(token).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(grant.url).toMatch(new RegExp(`/api/public/s/${token}$`));
    expect(grant.notice).toMatch(/turn this link off/);
    expect(looksLikeLoginToken(grant.url)).toBe(false);
    const row = await ShareGrant.findById(grant.id).lean();
    expect(JSON.stringify(row)).not.toContain(token);
    expect(row.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    // the list and history never show it again
    const again = await api.get("lakshmi", `/api/saved-items/${(await SavedItem.findOne().lean())._id}/shares`);
    expect(again.text).not.toContain(token);
    expect(again.text).not.toMatch(/tokenHash|"url"/);
  });

  it("defaults to a 180 day expiry for a link and shows the date; honours PUBLIC_SHARE_BASE_URL", async () => {
    process.env.PUBLIC_SHARE_BASE_URL = "https://scp.link/a/";
    const { grant } = await link();
    expect(grant.url.startsWith("https://scp.link/a/")).toBe(true);
    const days = (new Date(grant.expiresAt) - Date.now()) / 86400000;
    expect(days).toBeGreaterThan(179);
    expect(days).toBeLessThanOrEqual(180);
  });

  it("is private by default: no grant, no access for anyone", async () => {
    const item = await saved();
    expect((await api.get("ravi", "/api/shared-with-me")).body.data.items).toEqual([]);
    expect((await api.get("lakshmi", `/api/saved-items/${item.id}/shares`)).body.data.shares).toEqual([]);
  });

  it("refuses a draft with 409 item_not_approved, and a missing language with 422 and what exists", async () => {
    const draft = await saved("lakshmi", { status: "draft" });
    const r = await share(draft, { audience: "link" });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe("item_not_approved");
    const en = await saved("lakshmi", { languages: ["en"] });
    const l = await share(en, { audience: "link", language: "te" });
    expect(l.status).toBe(422);
    expect(l.body).toMatchObject({ code: "language_not_available", data: { available: ["en"] } });
  });

  it("rejects private as a created audience, unknown fields, and a past expiry", async () => {
    const item = await saved();
    expect((await share(item, { audience: "private" })).status).toBe(422);
    expect((await share(item, { audience: "link", teacherId: U.ravi.id })).status).toBe(400);
    expect((await share(item, { audience: "link", expiresAt: "2020-01-01T00:00:00Z" })).status).toBe(422);
  });

  it("a link expiry is always capped at SHARE_LINK_TTL_DAYS: null gets the cap, a later date is a 400", async () => {
    process.env.SHARE_LINK_TTL_DAYS = "30";
    const item = await saved();
    const days = async (expiresAt) => { const r = await share(item, { audience: "link", expiresAt }); return r.status === 201 ? Math.round((new Date(r.body.data.expiresAt) - Date.now()) / 86400000) : r; };
    expect(await days(null)).toBe(30);
    const late = await days("2999-01-01T00:00:00Z");
    expect(late.status).toBe(400);
    expect(late.body.message).toMatch(/at most 30 days/);
    expect(await days(new Date(Date.now() + 5 * 86400000).toISOString())).toBe(5);
  });

  it("only the owner can share; a colleague gets 404, not 403", async () => {
    const item = await saved();
    expect((await share(item, { audience: "school" }, "ravi")).status).toBe(404);
  });

  it("named people must be teachers of the same school (R1)", async () => {
    const item = await saved();
    const bad = await share(item, { audience: "named", granteeTeacherIds: [U.other.id] });
    expect(bad.status).toBe(422);
    expect(bad.body.code).toBe("grantee_not_in_school");
    expect((await share(item, { audience: "named", granteeTeacherIds: [] })).status).toBe(422);
    expect((await share(item, { audience: "named", granteeTeacherIds: [String(env.oid())] })).status).toBe(422);
    expect((await share(item, { audience: "named", granteeTeacherIds: [U.ravi.id] })).status).toBe(201);
  });

  it("needs the share permission", async () => {
    const item = await saved();
    expect((await share(item, { audience: "link" }, "viewer")).status).toBe(403);
  });
});

describe("the public link page", () => {
  it("opens without login and shows only allowed content, with every security header and no cookie", async () => {
    const { token } = await link({ share: { include: { teacherNotes: true, answerKey: true, senderName: true } } });
    const res = await api.pub(`/api/public/s/${token}`);
    expect(res.status).toBe(200);
    expect(res.text).toContain("Pressure, using bag straps");
    expect(res.text).toContain("Pressure is force on an area.");
    expect(res.text).toContain("ఒత్తిడి");
    expect(res.text).toContain("Shared by Lakshmi K.");
    expect(res.text).not.toMatch(/SECRET-ANSWER-KEY|TEACHER-ONLY NOTE/); // never for a link, even if the owner's include asks
    expect(res.headers).toMatchObject({
      "cache-control": "no-store", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff", "x-robots-tag": "noindex, nofollow",
    });
    expect(res.headers["content-security-policy"]).toMatch(/default-src 'none'.*frame-ancestors 'none'/);
    expect(res.headers["set-cookie"]).toBeUndefined();
    expect(res.text).toContain('property="og:title"');
  });

  it("shows no sender unless the owner chose it, and honours the language toggle only for both", async () => {
    const { token } = await link();
    const both = (await api.pub(`/api/public/s/${token}`)).text;
    expect(both).not.toContain("Shared by");
    expect(both).toContain("?lang=te");
    const en = (await api.pub(`/api/public/s/${token}?lang=en`)).text;
    expect(en).not.toContain("ఒత్తిడి");
    const { token: t2 } = await link({ share: { language: "en" } });
    expect((await api.pub(`/api/public/s/${t2}`)).text).not.toContain("?lang=");
  });

  it("writes nothing on read (no counts, no timestamps)", async () => {
    const { token, grant } = await link();
    const before = await ShareGrant.findById(grant.id).lean();
    await api.pub(`/api/public/s/${token}`);
    await api.pub(`/api/public/s/${token}/download`);
    const after = await ShareGrant.findById(grant.id).lean();
    expect(after).toEqual(before);
  });

  it("escapes a hostile title and block text", async () => {
    const evil = '<script>alert(1)</script>"><img src=x onerror=alert(1)>';
    const { token } = await link({ item: { title: evil.slice(0, 120), blocks: [{ type: "paragraph", text: { en: evil } }] } });
    const html = (await api.pub(`/api/public/s/${token}`)).text;
    expect(html).not.toMatch(/<script|<img/i);
  });

  it("a bad token shape and an unknown token are the same 404", async () => {
    for (const t of ["short", "7KQ2", "A".repeat(22), "a".repeat(40), "%00"]) {
      const res = await api.pub(`/api/public/s/${t}`);
      expect([404]).toContain(res.status);
      expect(res.text).toContain("This link is not available");
      expect(res.headers["cache-control"]).toBe("no-store");
    }
  });

  it("downloads an artefact as a file attachment", async () => {
    const { token } = await link();
    const res = await api.pub(`/api/public/s/${token}/download`);
    expect(res.status).toBe(200);
    expect(res.headers["content-disposition"]).toMatch(/attachment; filename="Pressure-using-bag-straps\.html"/);
    expect(res.text).not.toMatch(/SECRET-ANSWER-KEY/);
  });

  it("serves an upload through a short-lived signed redirect, not the blob url", async () => {
    const up = (await request(app).post("/api/saved-items/uploads").set("x-user", "lakshmi").attach("file", JPG, { filename: "m.jpg", contentType: "image/jpeg" }).field("title", "Map").field("sectionId", "sec-8b")).body.data;
    const g = (await share(up, { audience: "link" })).body.data;
    const t = tokenOf(g.url);
    const page = await api.pub(`/api/public/s/${t}`);
    expect(page.text).toContain(`/api/public/s/${t}/file`);
    expect(page.text).not.toMatch(/blob\.test|sas=/);
    const file = await request(app).get(`/api/public/s/${t}/file`);
    expect(file.status).toBe(302);
    expect(file.headers.location).toMatch(/^https:\/\/blob\.test\/.+sas=1$/);
    expect(file.headers["cache-control"]).toBe("no-store");
    await api.post("lakshmi", `/api/shares/${g.id}/revoke`, {});
    expect((await request(app).get(`/api/public/s/${t}/file`)).status).toBe(410);
  });
});

describe("a revoked or expired grant fails on the very next read", () => {
  it("link: revoke, then the same link is 410 on the next request", async () => {
    const { token, grant } = await link();
    expect((await api.pub(`/api/public/s/${token}`)).status).toBe(200);
    const r = await api.post("lakshmi", `/api/shares/${grant.id}/revoke`, {});
    expect(r.status).toBe(200);
    expect(r.body.data.note).toMatch(/cannot be pulled back/);
    const next = await api.pub(`/api/public/s/${token}`);
    expect(next.status).toBe(410);
    expect(next.text).toContain("This link has been turned off");
    expect((await api.pub(`/api/public/s/${token}/download`)).status).toBe(410);
    expect((await api.post("lakshmi", `/api/shares/${grant.id}/revoke`, {})).status).toBe(200); // idempotent
  });

  it("link: expiry fails on the next read with no job in between", async () => {
    const { token, grant } = await link();
    expect((await api.pub(`/api/public/s/${token}`)).status).toBe(200);
    await ShareGrant.updateOne({ _id: grant.id }, { expiresAt: new Date(Date.now() - 1000) });
    expect((await api.pub(`/api/public/s/${token}`)).status).toBe(410);
  });

  it("school and named: revoke and expiry stop the reader at once", async () => {
    const item = await saved();
    const school = (await share(item, { audience: "school", access: "view" })).body.data;
    const named = (await share(item, { audience: "named", granteeTeacherIds: [U.ravi.id] })).body.data;
    expect((await api.get("ravi", `/api/shared-with-me/${school.id}`)).status).toBe(200);
    expect((await api.get("ravi", `/api/shared-with-me/${named.id}`)).status).toBe(200);
    await api.post("lakshmi", `/api/shares/${school.id}/revoke`, {});
    await ShareGrant.updateOne({ _id: named.id }, { expiresAt: new Date(Date.now() - 1) });
    expect((await api.get("ravi", `/api/shared-with-me/${school.id}`)).status).toBe(404);
    expect((await api.get("ravi", `/api/shared-with-me/${named.id}`)).status).toBe(404);
    expect((await api.get("ravi", "/api/shared-with-me")).body.data.items).toEqual([]);
  });

  it("deleting the item turns every link off at once; undo brings them back", async () => {
    const { token, item } = await link();
    await request(app).delete(`/api/saved-items/${item.id}`).set("x-user", "lakshmi");
    expect((await api.pub(`/api/public/s/${token}`)).status).toBe(410);
    await api.post("lakshmi", `/api/saved-items/${item.id}/restore`, {});
    expect((await api.pub(`/api/public/s/${token}`)).status).toBe(200);
  });

  it("a draft that was approved and then edited back to draft stops being served", async () => {
    const { token, item } = await link();
    await SavedItem.updateOne({ _id: item.id }, { status: "draft" });
    expect((await api.pub(`/api/public/s/${token}`)).status).toBe(410);
  });
});

describe("R1: another school's teacher gets nothing without a grant", () => {
  it("cannot read, list, copy or fetch the file of a school or named grant", async () => {
    const item = await saved();
    const school = (await share(item, { audience: "school", access: "copy" })).body.data;
    const named = (await share(item, { audience: "named", granteeTeacherIds: [U.ravi.id] })).body.data;
    for (const g of [school, named]) {
      expect((await api.get("other", `/api/shared-with-me/${g.id}`)).status).toBe(404);
      expect((await api.get("other", `/api/shared-with-me/${g.id}/file`)).status).toBe(404);
      expect((await api.post("other", `/api/shared-with-me/${g.id}/copy`, { sectionId: "sec-9z" })).status).toBe(404);
    }
    expect((await api.get("other", "/api/shared-with-me")).body.data.items).toEqual([]);
    expect((await api.get("other", `/api/saved-items/${item.id}`)).status).toBe(404);
    expect((await api.get("other", `/api/saved-items/${item.id}/file`)).status).toBe(404);
    expect((await api.get("other", `/api/saved-items/${item.id}/shares`)).status).toBe(404);
    expect((await api.get("other", "/api/saved-items")).body.data.total).toBe(0);
    expect((await api.get("other", "/api/shares")).body.data.items).toEqual([]);
  });

  it("cannot change or revoke someone else's grant", async () => {
    const item = await saved();
    const g = (await share(item, { audience: "school" })).body.data;
    for (const who of ["ravi", "other"]) {
      expect((await api.post(who, `/api/shares/${g.id}/revoke`, {})).status).toBe(404);
      expect((await api.patch(who, `/api/shares/${g.id}`, { access: "copy" })).status).toBe(404);
    }
    expect((await api.pub(`/api/public/s/${"A".repeat(22)}`)).status).toBe(404);
  });

  it("a school grant is for the grant's school, not for 'a school': the same-school colleague reads, others do not", async () => {
    const item = await saved();
    const g = (await share(item, { audience: "school" })).body.data;
    expect((await api.get("ravi", `/api/shared-with-me/${g.id}`)).status).toBe(200);
    expect((await api.get("meena", `/api/shared-with-me/${g.id}`)).status).toBe(200);
    expect((await api.get("other", `/api/shared-with-me/${g.id}`)).status).toBe(404);
  });

  it("a school colleague who is not named reads nothing from a named grant; a link grant is not readable by id", async () => {
    const item = await saved();
    const named = (await share(item, { audience: "named", granteeTeacherIds: [U.ravi.id] })).body.data;
    expect((await api.get("meena", `/api/shared-with-me/${named.id}`)).status).toBe(404);
    const l = (await share(item, { audience: "link" })).body.data;
    expect((await api.get("ravi", `/api/shared-with-me/${l.id}`)).status).toBe(404);
    expect((await api.get("ravi", "/api/shared-with-me")).body.data.items.map((i) => i.grantId)).toEqual([named.id]);
  });

  it("the owner is not served her own grant through the recipient route", async () => {
    const item = await saved();
    const g = (await share(item, { audience: "school" })).body.data;
    expect((await api.get("lakshmi", `/api/shared-with-me/${g.id}`)).status).toBe(404);
  });
});

describe("recipients: view, copy, notes and keys", () => {
  it("a school reader sees content without notes or key unless the owner turned them on", async () => {
    const item = await saved();
    const plain = (await share(item, { audience: "school" })).body.data;
    expect(JSON.stringify((await api.get("ravi", `/api/shared-with-me/${plain.id}`)).body)).not.toMatch(/SECRET|TEACHER-ONLY/);
    const full = (await share(item, { audience: "school", include: { teacherNotes: true, answerKey: true } })).body.data;
    const read = (await api.get("ravi", `/api/shared-with-me/${full.id}`)).body.data;
    expect(JSON.stringify(read.blocks)).toMatch(/TEACHER-ONLY NOTE/);
    expect(JSON.stringify(read.blocks)).toMatch(/SECRET-ANSWER-KEY/);
    expect(read).toMatchObject({ access: "view", canCopy: false, owner: "Lakshmi K." });
  });

  it("view-only cannot copy (403); copy access makes a draft the recipient OWNS, which needs approval again", async () => {
    const item = await saved();
    const view = (await share(item, { audience: "school", access: "view" })).body.data;
    const denied = await api.post("ravi", `/api/shared-with-me/${view.id}/copy`, { sectionId: "sec-7a" });
    expect(denied.status).toBe(403);
    expect(denied.body.code).toBe("view_only");
    const copyable = (await share(item, { audience: "school", access: "copy" })).body.data;
    const made = await api.post("ravi", `/api/shared-with-me/${copyable.id}/copy`, { sectionId: "sec-7a", sectionLabel: "7A" });
    expect(made.status).toBe(201);
    expect(made.body.data).toMatchObject({ status: "draft", origin: "agent" === made.body.data.origin ? "x" : "copied_from_share", section: { id: "sec-7a" } });
    const mine = await SavedItem.findById(made.body.data.id).lean();
    expect(String(mine.teacherId)).toBe(U.ravi.id);
    expect(JSON.stringify(mine.blocks)).not.toMatch(/SECRET|TEACHER-ONLY/);
    expect(await ShareGrant.countDocuments({ savedItemId: mine._id })).toBe(0); // the copy is private
    expect((await api.get("lakshmi", `/api/saved-items/${made.body.data.id}`)).status).toBe(404); // and Lakshmi cannot see it
  });

  it("a copy uses the language stored on the grant", async () => {
    const item = await saved();
    const g = (await share(item, { audience: "school", access: "copy", language: "en" })).body.data;
    const made = await api.post("ravi", `/api/shared-with-me/${g.id}/copy`, { sectionId: "sec-7a" });
    const mine = await SavedItem.findById(made.body.data.id).lean();
    expect(JSON.stringify(mine.blocks)).not.toMatch(/ఒత్తిడి/);
    expect(JSON.stringify(mine.blocks)).toMatch(/Pressure is force/);
    expect(mine.languages).toEqual(["en"]);
  });

  it("an upload is not copied", async () => {
    const up = (await request(app).post("/api/saved-items/uploads").set("x-user", "lakshmi").attach("file", JPG, { filename: "m.jpg", contentType: "image/jpeg" }).field("title", "Map").field("sectionId", "sec-8b")).body.data;
    const g = (await share(up, { audience: "school", access: "copy" })).body.data;
    expect((await api.post("ravi", `/api/shared-with-me/${g.id}/copy`, { sectionId: "sec-7a" })).status).toBe(409);
    const f = await api.get("ravi", `/api/shared-with-me/${g.id}/file`);
    expect(f.status).toBe(200);
    expect(f.body.data.url).toContain("sas=1");
  });
});

describe("the agent workspace deleted the entry: by-source removal and copy approval", () => {
  it("removes the item, turns every grant off for good (restore cannot bring it back), and is idempotent", async () => {
    const source = { type: "journey_artifact", id: "entry-1" };
    const item = await saved("lakshmi", { source });
    const school = (await share(item, { audience: "school" })).body.data;
    const { token } = { token: tokenOf((await share(item, { audience: "link" })).body.data.url) };
    const del = await request(app).delete("/api/saved-items/by-source/journey_artifact/entry-1").set("x-user", "lakshmi");
    expect(del.body.data).toEqual({ removed: true, grantsRevoked: 2 });
    expect((await api.pub(`/api/public/s/${token}`)).status).toBe(410);
    expect((await api.get("ravi", `/api/shared-with-me/${school.id}`)).status).toBe(404);
    await api.post("lakshmi", `/api/saved-items/${item.id}/restore`, {});
    expect((await api.pub(`/api/public/s/${token}`)).status).toBe(410); // restore does not revive a grant that was revoked
    const again = await request(app).delete("/api/saved-items/by-source/journey_artifact/entry-1").set("x-user", "lakshmi");
    expect(again.body.data.removed).toBe(true);
    expect((await request(app).delete("/api/saved-items/by-source/journey_artifact/nope").set("x-user", "lakshmi")).body.data).toEqual({ removed: false, grantsRevoked: 0 });
  });
  it("only touches the caller's own items", async () => {
    await saved("lakshmi", { source: { type: "journey_artifact", id: "entry-2" } });
    const res = await request(app).delete("/api/saved-items/by-source/journey_artifact/entry-2").set("x-user", "ravi");
    expect(res.body.data.removed).toBe(false);
    expect((await api.get("lakshmi", "/api/saved-items")).body.data.total).toBe(1);
  });
  it("a copy is approved by its owner, once, and nothing else can use that route", async () => {
    const item = await saved();
    const g = (await share(item, { audience: "school", access: "copy" })).body.data;
    const copy = (await api.post("ravi", `/api/shared-with-me/${g.id}/copy`, { sectionId: "sec-7a" })).body.data;
    expect((await share({ id: copy.id }, { audience: "school" }, "ravi")).status).toBe(409); // a draft copy cannot be shared yet
    expect((await api.post("ravi", `/api/saved-items/${copy.id}/approve-copy`, {})).body.data.status).toBe("approved");
    expect((await api.post("lakshmi", `/api/saved-items/${item.id}/approve-copy`, {})).status).toBe(409); // her own item is not a copy
    expect((await api.post("lakshmi", `/api/saved-items/${copy.id}/approve-copy`, {})).status).toBe(404);
  });
});

describe("changing a grant", () => {
  it("takes effect on the next read: access, audience, expiry", async () => {
    const item = await saved();
    const g = (await share(item, { audience: "school", access: "view" })).body.data;
    expect((await api.get("ravi", `/api/shared-with-me/${g.id}`)).body.data.canCopy).toBe(false);
    await api.patch("lakshmi", `/api/shares/${g.id}`, { access: "copy" });
    expect((await api.get("ravi", `/api/shared-with-me/${g.id}`)).body.data.canCopy).toBe(true);
    await api.patch("lakshmi", `/api/shares/${g.id}`, { audience: "named", granteeTeacherIds: [U.meena.id] });
    expect((await api.get("ravi", `/api/shared-with-me/${g.id}`)).status).toBe(404);
    expect((await api.get("meena", `/api/shared-with-me/${g.id}`)).status).toBe(200);
    await api.patch("lakshmi", `/api/shares/${g.id}`, { expiresAt: new Date(Date.now() + 1000).toISOString() });
    expect((await api.get("meena", `/api/shared-with-me/${g.id}`)).status).toBe(200);
  });

  it("link to school kills the old link; school to link mints a new one; private revokes", async () => {
    const { token, grant, item } = await link();
    const toSchool = await api.patch("lakshmi", `/api/shares/${grant.id}`, { audience: "school" });
    expect(toSchool.status).toBe(200);
    expect(toSchool.body.data.url).toBeUndefined();
    expect((await api.pub(`/api/public/s/${token}`)).status).toBe(404);
    const toLink = await api.patch("lakshmi", `/api/shares/${grant.id}`, { audience: "link" });
    const fresh = tokenOf(toLink.body.data.url);
    expect(fresh).not.toBe(token);
    expect((await api.pub(`/api/public/s/${fresh}`)).status).toBe(200);
    expect((await api.pub(`/api/public/s/${token}`)).status).toBe(404);
    const priv = await api.patch("lakshmi", `/api/shares/${grant.id}`, { audience: "private" });
    expect(priv.body.data.state).toBe("revoked");
    expect((await api.pub(`/api/public/s/${fresh}`)).status).toBe(410);
    expect((await api.patch("lakshmi", `/api/shares/${grant.id}`, { access: "copy" })).status).toBe(409);
    expect(item.id).toBeTruthy();
  });
});

describe("class records can never be shared, by any route", () => {
  const recordKinds = ["plan", "check", "gap", "outcome", "note", "follow_up", "class_record"];

  it("a row of a class-record kind cannot be shared, and a grant forged for it serves nothing (public, named, school)", async () => {
    for (const kind of recordKinds) {
      // forced in with the driver, past the schema: the API must still refuse
      const row = { _id: env.oid(), schoolId: "school-1", teacherId: new mongoose.Types.ObjectId(U.lakshmi.id), sectionId: "sec-8b", kind, title: `rec ${kind}`, status: "approved", origin: "agent", languages: ["en"], blocks: [{ type: "paragraph", role: "content", text: { en: "PRIVATE CLASS RECORD" } }], deletedAt: null };
      await SavedItem.collection.insertOne(row);
      const id = String(row._id);
      expect((await share({ id }, { audience: "link" })).status).toBe(422);
      expect((await share({ id }, { audience: "school" })).status).toBe(422);
      expect((await share({ id }, { audience: "named", granteeTeacherIds: [U.ravi.id] })).status).toBe(422);
      const tokenStr = require("../../../helper/share.token").newShareToken();
      const forged = { _id: env.oid(), savedItemId: row._id, schoolId: "school-1", teacherId: row.teacherId, audience: "link", access: "copy", tokenHash: require("../../../helper/share.token").hashShareToken(tokenStr), granteeTeacherIds: [], revokedAt: null, expiresAt: null, include: {} };
      await ShareGrant.collection.insertOne(forged);
      const pub = await api.pub(`/api/public/s/${tokenStr}`);
      expect(pub.status).not.toBe(200);
      expect(pub.text).not.toContain("PRIVATE CLASS RECORD");
      expect((await api.pub(`/api/public/s/${tokenStr}/download`)).status).not.toBe(200);
      await ShareGrant.collection.updateOne({ _id: forged._id }, { $set: { audience: "school", tokenHash: undefined } });
      const read = await api.get("ravi", `/api/shared-with-me/${forged._id}`);
      expect(read.status).toBe(404);
      expect(read.text).not.toContain("PRIVATE CLASS RECORD");
    }
  });

  it("promote, patch and the list never accept them either", async () => {
    for (const kind of recordKinds) expect((await api.post("lakshmi", "/api/saved-items", env.artefact({ kind }))).status).toBe(422);
    const it = await saved();
    expect((await api.patch("lakshmi", `/api/saved-items/${it.id}`, { kind: "plan" })).status).toBe(400);
  });
});

describe("history and the feature flag", () => {
  it("history is only the caller's own, takes no teacher parameter, and holds no reader data", async () => {
    const a = await saved("lakshmi");
    const b = await saved("ravi");
    await share(a, { audience: "school" });
    await share(b, { audience: "school" }, "ravi");
    const mine = (await api.get("lakshmi", "/api/shares")).body.data;
    expect(mine.total).toBe(1);
    expect(mine.items[0]).toMatchObject({ itemTitle: "Pressure, using bag straps", audience: "school", state: "active" });
    expect((await api.get("lakshmi", `/api/shares?teacherId=${U.ravi.id}`)).status).toBe(400);
    expect(JSON.stringify(mine)).not.toMatch(/"(views?|viewCount|opened\w*|recipients?|userAgent|ip|viewers?|readers?)"\s*:/i);
  });

  it("flag off: share, history, shared-with-me and public all answer 404, old links included; revoking still works", async () => {
    const { token, grant, item } = await link();
    process.env.FEATURE_SHARE_ENABLED = "false";
    expect((await share(item, { audience: "link" })).status).toBe(404);
    expect((await api.get("lakshmi", "/api/shares")).status).toBe(404);
    expect((await api.get("ravi", "/api/shared-with-me")).status).toBe(404);
    expect((await api.get("lakshmi", `/api/saved-items/${item.id}/shares`)).status).toBe(404);
    expect((await api.pub(`/api/public/s/${token}`)).status).toBe(404);
    expect((await api.get("lakshmi", `/api/saved-items/${item.id}`)).status).toBe(200); // saved work is not behind the flag
    expect((await api.post("lakshmi", `/api/shares/${grant.id}/revoke`, {})).status).toBe(200);
  });

  it("a revoked grant stays in the owner's history with its title after the item is deleted", async () => {
    const { item, grant } = await link();
    await request(app).delete(`/api/saved-items/${item.id}`).set("x-user", "lakshmi");
    await api.post("lakshmi", `/api/shares/${grant.id}/revoke`, {});
    const h = (await api.get("lakshmi", "/api/shares")).body.data.items[0];
    expect(h).toMatchObject({ itemTitle: "Pressure, using bag straps", state: "revoked" });
  });
});

describe("R4: no response carries a bearer token or credential", () => {
  const FORBIDDEN = /"(token|accessToken|access_token|refreshToken|authorization|password|secret|apiKey|api_key|bearer|otp|tokenHash|credential)"\s*:/i;
  it("scans every response body seen in this file", () => {
    expect(seen.length).toBeGreaterThan(40);
    for (const body of seen) {
      expect(body).not.toMatch(FORBIDDEN);
      expect(looksLikeLoginToken(body)).toBe(false);
    }
  });
  it("a share URL carries the capability token only: never a signed-in user's token", async () => {
    const { grant } = await link();
    expect(grant.url).not.toContain(U.lakshmi.id);
    expect(looksLikeLoginToken(grant.url)).toBe(false);
  });
});
