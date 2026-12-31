// Share grants (#863, design 4.4.2 WS-1). Grants, not links: audience, access, expiry, revoked flag, owner.
// Every read re-checks the grant (helper/share.access.js). Access never comes from tenant or school alone.
const mongoose = require("mongoose");
const SavedItem = require("../models/saved.item.model");
const ShareGrant = require("../models/share.grant.model");
require("../models/role.model"); // populate("roles.role") needs it registered
const User = require("../models/user.model");
const AppError = require("../helper/app.error");
const C = require("../helper/saved.work.constants");
const { schoolDependency } = require("../helper/permission.helper");
const { evaluateGrant, mayCopy, grantState } = require("../helper/share.access");
const { newShareToken, hashShareToken, isShareTokenShape } = require("../helper/share.token");
const { selectBlocks, senderLabel } = require("../helper/share.render");
const { buildSearchText } = require("../helper/saved.item.search");
const { blobBelongsTo } = require("../helper/object.layout");
const blob = require("../services/storage.service");
const items = require("./saved.item.manager");

const NOTICE_LINK = "You can turn this link off any time. Files already sent cannot be pulled back.";
const notFound = () => new AppError("This item is no longer here", 404);
const DAY = 86400000;

const baseUrl = (req) => (process.env.PUBLIC_SHARE_BASE_URL || `${req.protocol}://${req.get("host")}/api/public/s`).replace(/\/+$/, "");

function ensureEnabled() {
  if (!items.shareEnabled()) throw new AppError("Not found", 404);
}

// ids -> teachers of this school. Anything else is refused without saying whether the id exists.
async function sameSchoolTeachers(p, ids) {
  const unique = [...new Set(ids.map(String))];
  if (!unique.length || !unique.every((id) => C.OBJECT_ID.test(id))) throw new AppError("Choose teachers from your school", 422);
  const users = await User.find({ _id: { $in: unique }, isDeleted: { $ne: true } }).populate("roles.role");
  const ok = users.filter((u) => {
    try { return String(schoolDependency(u.roles)) === p.schoolId; } catch { return false; }
  });
  if (ok.length !== unique.length) throw Object.assign(new AppError("Choose teachers from your school", 422), { code: "grantee_not_in_school" });
  return ok.map((u) => u._id);
}

function expiry(body, audience, now = new Date()) {
  const days = Number(process.env.SHARE_LINK_TTL_DAYS) || C.LINK_TTL_DAYS_DEFAULT;
  const max = new Date(now.getTime() + days * DAY);
  if (body.expiresAt === undefined || body.expiresAt === null) return audience === "link" ? max : null;
  const at = new Date(body.expiresAt);
  if (Number.isNaN(at.getTime()) || at <= now) throw new AppError("Choose an expiry in the future", 422);
  if (audience === "link" && at > max) throw new AppError(`A link can stay open for at most ${days} days. Choose an expiry on or before ${max.toISOString().slice(0, 10)}.`, 400);
  return at;
}

const view = (g, extra = {}) => ({ ...items.grantView(g), savedItemId: String(g.savedItemId), itemTitle: g.itemTitle, itemKind: g.itemKind, sectionLabel: g.sectionLabel, state: grantState(g), ...extra });

async function create(p, req, itemId, body) {
  ensureEnabled();
  const item = await items.ownItem(p, itemId);
  if (!C.SHAREABLE_KINDS.includes(item.kind)) throw new AppError("A class record is never shareable", 422);
  if (item.status !== "approved") throw Object.assign(new AppError("Approve this first, then share it", 409), { code: "item_not_approved" });
  if (!["named", "school", "link"].includes(body.audience)) throw new AppError("Choose who can see it: named teachers, your school, or anyone with the link", 422);
  const language = body.language ?? "both";
  const have = item.languages ?? ["en"];
  if (language !== "both" && !have.includes(language) || language === "both" && !have.length) {
    throw Object.assign(new AppError("This item has no version in that language yet", 422), { code: "language_not_available", available: have });
  }
  const grant = new ShareGrant({
    savedItemId: item._id, schoolId: p.schoolId, teacherId: p.userId, audience: body.audience, access: body.access ?? "view", language,
    include: { teacherNotes: body.include?.teacherNotes === true, answerKey: body.include?.answerKey === true, senderName: body.include?.senderName === true },
    expiresAt: expiry(body, body.audience), itemTitle: item.title, itemKind: item.kind, sectionLabel: item.sectionLabel,
  });
  if (body.audience === "named") grant.granteeTeacherIds = await sameSchoolTeachers(p, body.granteeTeacherIds ?? []);
  let token;
  if (body.audience === "link") { token = newShareToken(); grant.tokenHash = hashShareToken(token); }
  await grant.save();
  return view(grant, token ? { url: `${baseUrl(req)}/${token}`, notice: NOTICE_LINK } : {});
}

async function ownGrant(p, id) {
  if (!C.OBJECT_ID.test(String(id))) throw notFound();
  const grant = await ShareGrant.findOne({ _id: id, teacherId: p.userId, schoolId: p.schoolId });
  if (!grant) throw notFound();
  return grant;
}

async function listForItem(p, itemId) {
  ensureEnabled();
  const item = await items.ownItem(p, itemId);
  const grants = await ShareGrant.find({ savedItemId: item._id, teacherId: p.userId }).sort({ createdAt: -1 });
  return { shares: grants.map((g) => view(g)) };
}

// Change audience, access, language, include, expiry or the named teachers. Takes effect on the very next read.
// "private" is the absence of access, so changing to it revokes.
async function change(p, req, id, body) {
  ensureEnabled();
  const grant = await ownGrant(p, id);
  if (grant.revokedAt) throw Object.assign(new AppError("This share is already turned off", 409), { code: "grant_revoked" });
  if (body.audience === "private") return revoke(p, id);
  let token;
  const next = body.audience ?? grant.audience;
  if (body.audience && body.audience !== grant.audience) {
    grant.audience = body.audience;
    if (body.audience === "link") { token = newShareToken(); grant.tokenHash = hashShareToken(token); grant.granteeTeacherIds = []; }
    else grant.tokenHash = undefined; // the old link dies with the change
    if (body.audience !== "named") grant.granteeTeacherIds = [];
    if (body.expiresAt === undefined) grant.expiresAt = expiry({}, body.audience);
  }
  if (next === "named" && body.granteeTeacherIds) grant.granteeTeacherIds = await sameSchoolTeachers(p, body.granteeTeacherIds);
  if (body.access) grant.access = body.access;
  if (body.language) grant.language = body.language;
  if (body.include) grant.include = { ...grant.include?.toObject?.(), ...body.include };
  if (body.expiresAt !== undefined) grant.expiresAt = expiry(body, next);
  await grant.save();
  return view(grant, token ? { url: `${baseUrl(req)}/${token}`, notice: NOTICE_LINK } : {});
}

// A kill switch never blocks stopping: no feature flag here. Idempotent.
async function revoke(p, id) {
  const grant = await ownGrant(p, id);
  if (!grant.revokedAt) {
    grant.revokedAt = new Date();
    await grant.save();
  }
  return { ...view(grant), note: "Sharing is off. Files already sent cannot be pulled back." };
}

// The owner's own history: always teacherId = the caller, no teacher parameter. No reader data exists to show.
async function history(p, q) {
  ensureEnabled();
  const page = Math.max(1, Number(q.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(q.limit) || 20));
  const filter = { teacherId: p.userId, schoolId: p.schoolId };
  const [rows, total] = await Promise.all([ShareGrant.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit), ShareGrant.countDocuments(filter)]);
  return { items: rows.map((g) => view(g)), total, page, limit };
}

// ---- readers who are signed in: named teachers and the owner's school ----
const viewerOf = (p) => ({ userId: p.userId, schoolId: p.schoolId });

async function readableGrant(p, id) {
  if (!C.OBJECT_ID.test(String(id))) throw notFound();
  const grant = await ShareGrant.findById(id);
  const item = grant && (await SavedItem.findById(grant.savedItemId).select("+searchText"));
  const decision = evaluateGrant(grant, item, viewerOf(p));
  // an unknown grant, someone else's grant and a denied one all look the same
  if (!decision.allowed || String(grant.teacherId) === p.userId) throw notFound();
  return { grant, item, decision };
}

async function sharedWithMe(p) {
  ensureEnabled();
  const now = new Date();
  const grants = await ShareGrant.find({
    schoolId: p.schoolId, teacherId: { $ne: p.userId }, revokedAt: null, $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
    $and: [{ $or: [{ audience: "school" }, { audience: "named", granteeTeacherIds: p.userId }] }],
  }).sort({ createdAt: -1 }).limit(100);
  const found = await SavedItem.find({ _id: { $in: grants.map((g) => g.savedItemId) } });
  const byId = new Map(found.map((i) => [String(i._id), i]));
  const out = [];
  for (const g of grants) {
    const item = byId.get(String(g.savedItemId));
    if (!evaluateGrant(g, item, viewerOf(p), now).allowed) continue;
    const owner = await User.findById(g.teacherId).select("identity.name");
    out.push({ grantId: String(g._id), access: g.access, audience: g.audience, title: item.title, kind: item.kind, sectionLabel: item.sectionLabel ?? null, owner: senderLabel(owner?.identity?.name), sharedAt: g.createdAt, expiresAt: g.expiresAt ?? null });
  }
  return { items: out };
}

async function readShared(p, id) {
  ensureEnabled();
  const { grant, item, decision } = await readableGrant(p, id);
  const owner = await User.findById(grant.teacherId).select("identity.name");
  return {
    grantId: String(grant._id), access: decision.access, canCopy: mayCopy(decision), title: item.title, kind: item.kind, subtype: item.subtype ?? null,
    sectionLabel: item.sectionLabel ?? null, owner: senderLabel(owner?.identity?.name), languages: item.languages,
    blocks: item.kind === "upload" ? [] : selectBlocks(item.blocks, { include: grant.include, language: grant.language, audienceKind: grant.audience }),
    upload: item.upload ? { originalName: item.upload.originalName, mimeType: item.upload.mimeType, sizeBytes: item.upload.sizeBytes } : undefined,
    expiresAt: grant.expiresAt ?? null,
  };
}

async function sharedFile(p, id) {
  ensureEnabled();
  const { item } = await readableGrant(p, id);
  if (!item.upload || !blobBelongsTo(item.upload.blobName, item.teacherId)) throw new AppError("This item has no file", 404);
  return blob.getUploadReadUrl(item.upload.blobName, { downloadName: item.upload.originalName });
}

// A recipient who copies OWNS the copy. It starts as a draft under their name and goes through teacher approval
// again in journey-ai before use. No shared editing in version 1; an upload is not copied here.
async function copy(p, id, body) {
  ensureEnabled();
  const { grant, item, decision } = await readableGrant(p, id);
  if (!mayCopy(decision)) throw Object.assign(new AppError("This was shared to view only", 403), { code: "view_only" });
  if (item.kind === "upload") throw new AppError("A file cannot be copied here. Download it instead.", 409);
  const clone = new SavedItem({
    schoolId: p.schoolId, teacherId: p.userId, sectionId: body.sectionId, sectionLabel: body.sectionLabel, kind: item.kind, subtype: item.subtype,
    title: item.title, chapterId: item.chapterId, chapterPath: item.chapterPath, chapterTitle: item.chapterTitle, packVersion: item.packVersion,
    status: "draft", origin: "copied_from_share", languages: grant.language && grant.language !== "both" ? [grant.language] : item.languages,
    blocks: selectBlocks(item.blocks, { include: grant.include, language: grant.language ?? "both", audienceKind: grant.audience }),
  });
  clone.searchText = buildSearchText(clone);
  await clone.save();
  return items.summary(clone);
}

// ---- anyone with the link: no login, capability for ONE artefact ----
const GONE = new Set(["revoked", "expired", "item_unavailable", "not_approved"]);

async function resolveLink(token) {
  if (!items.shareEnabled()) return { status: 404 };
  if (!isShareTokenShape(token)) return { status: 404 }; // a bad shape never reaches the database
  const grant = await ShareGrant.findOne({ tokenHash: hashShareToken(token) });
  if (!grant) return { status: 404 };
  const item = await SavedItem.findById(grant.savedItemId);
  const decision = evaluateGrant(grant, item, { viaToken: true });
  if (!decision.allowed) return { status: GONE.has(decision.reason) ? 410 : 404 };
  const owner = grant.include?.senderName ? await User.findById(grant.teacherId).select("identity.name") : null;
  return { status: 200, grant, item, sender: owner ? senderLabel(owner.identity?.name) : "" };
}

async function linkFileUrl(token) {
  const r = await resolveLink(token);
  if (r.status !== 200) return r;
  if (!r.item.upload) return { status: 404 };
  return { status: 200, ...(await blob.getUploadReadUrl(r.item.upload.blobName, { downloadName: r.item.upload.originalName })) };
}

module.exports = { create, listForItem, change, revoke, history, sharedWithMe, readShared, sharedFile, copy, resolveLink, linkFileUrl, NOTICE_LINK };
