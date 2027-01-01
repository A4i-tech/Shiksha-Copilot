// Saved work and uploads (#863). Every query carries the caller's teacherId; a foreign or deleted id is a 404, never a 403.
const crypto = require("crypto");
const mongoose = require("mongoose");
const SavedItem = require("../models/saved.item.model");
const ShareGrant = require("../models/share.grant.model");
const AppError = require("../helper/app.error");
const C = require("../helper/saved.work.constants");
const { buildSearchText, escapeRegex, snippetFor } = require("../helper/saved.item.search");
const { uploadBlobName, blobBelongsTo, tenantKey } = require("../helper/object.layout");
const blob = require("../services/storage.service");

const env = (name, fallback) => (process.env[name] ? Number(process.env[name]) : fallback);
const maxItems = () => env("SAVED_WORK_MAX_ITEMS", 200);
const maxBytes = () => env("SAVED_WORK_MAX_UPLOAD_MB", 200) * 1024 * 1024;
const notFound = () => new AppError("This item is no longer here", 404);

const shareEnabled = () => process.env.FEATURE_SHARE_ENABLED === "true";
const whatsappEnabled = () => process.env.FEATURE_WHATSAPP_SHARE_ENABLED === "true";

function config() {
  return {
    share: { enabled: shareEnabled(), whatsapp: shareEnabled() && whatsappEnabled(), linkTtlDays: env("SHARE_LINK_TTL_DAYS", C.LINK_TTL_DAYS_DEFAULT), languages: C.LANGUAGES },
    uploads: { maxImageBytes: 5 * 1024 * 1024, maxDocBytes: 10 * 1024 * 1024, types: ["image/jpeg", "image/png", "application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"] },
    deleteUndoSeconds: C.DELETE_UNDO_SECONDS,
    tenant: tenantKey(),
  };
}

// the caller's own live item, or 404
async function ownItem(p, id, { withText = false } = {}) {
  if (!C.OBJECT_ID.test(String(id))) throw notFound();
  const query = SavedItem.findOne({ _id: id, teacherId: p.userId, schoolId: p.schoolId, deletedAt: null });
  const item = await (withText ? query.select("+searchText") : query);
  if (!item) throw notFound();
  return item;
}

async function activeShareCounts(ids, now = new Date()) {
  if (!ids.length) return new Map();
  const rows = await ShareGrant.aggregate([
    { $match: { savedItemId: { $in: ids }, revokedAt: null, $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] } },
    { $group: { _id: "$savedItemId", n: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r) => [String(r._id), r.n]));
}

function summary(item, shareCount = 0, snippet) {
  const out = {
    id: String(item._id), kind: item.kind, subtype: item.subtype ?? null, title: item.title, status: item.status, origin: item.origin,
    section: { id: item.sectionId, label: item.sectionLabel ?? null },
    chapter: item.chapterId || item.chapterPath ? { id: item.chapterId ?? null, path: item.chapterPath ?? null, title: item.chapterTitle ?? null } : null,
    packVersion: item.packVersion ?? null, languages: item.languages, createdAt: item.createdAt, shareCount,
    retention: item.retention ? { policy: item.retention.policy, expiresAt: item.retention.expiresAt ?? null } : null,
  };
  if (item.upload) out.upload = { originalName: item.upload.originalName, mimeType: item.upload.mimeType, sizeBytes: item.upload.sizeBytes, uploadKind: item.upload.uploadKind, agentCanUse: item.upload.agentCanUse };
  if (snippet) out.snippet = snippet;
  return out;
}

function assertArtefact(body) {
  if (C.CLASS_RECORD_KINDS.includes(String(body.kind)) || C.CLASS_RECORD_SOURCES.includes(String(body.source?.type))) {
    throw new AppError("A class record is never saved as shareable work. Only explanations, question sets, activities and handouts can be.", 422);
  }
  if (!C.KINDS.includes(body.kind) || body.kind === "upload") throw new AppError("This kind of item cannot be saved here", 422);
}

// journey-ai promotes an artefact the teacher approved. Idempotent by (teacher, source.type, source.id).
// An upload is never created or changed through here, and a soft-deleted row is left alone.
async function promote(p, body) {
  assertArtefact(body);
  if (body.status && !C.STATUSES.includes(body.status)) throw new AppError("Unknown status", 422);
  const fields = {
    kind: body.kind, subtype: body.subtype, sectionId: body.sectionId, sectionLabel: body.sectionLabel, chapterId: body.chapterId,
    chapterPath: body.chapterPath, chapterTitle: body.chapterTitle, packVersion: body.packVersion, status: body.status,
    languages: body.languages?.length ? body.languages : ["en"], blocks: body.blocks,
  };
  let existing = null;
  if (body.source?.id) existing = await SavedItem.findOne({ teacherId: p.userId, "source.type": body.source.type, "source.id": String(body.source.id) }).select("+searchText");
  if (existing?.deletedAt) return { item: summary(existing), created: false, skipped: "deleted" };
  if (existing) {
    if (existing.origin === "teacher_upload") throw new AppError("The agent never changes an upload", 409);
    // a teacher's rename stands: the title is only refreshed while she has not renamed it
    const { status, blocks, ...rest } = fields; // a re-promote keeps the stored status and blocks unless the payload sends them
    Object.assign(existing, rest, status && { status }, blocks && { blocks }, existing.titleEdited ? {} : { title: body.title });
    existing.searchText = buildSearchText(existing);
    await existing.save();
    return { item: summary(existing), created: false };
  }
  const item = new SavedItem({
    ...fields, status: fields.status ?? "draft", title: body.title, schoolId: p.schoolId, teacherId: p.userId, origin: "agent",
    source: body.source?.id ? { type: body.source.type, id: String(body.source.id) } : undefined,
    retention: body.retention,
  });
  item.searchText = buildSearchText(item);
  try {
    await item.save();
  } catch (error) {
    if (error.code !== 11000) throw error;
    return promote(p, body); // lost a race with the same artefact: update the one that won
  }
  return { item: summary(item), created: true };
}

async function upload(p, { file, detected, cleanName, fields }) {
  const [count, size] = await Promise.all([
    SavedItem.countDocuments({ teacherId: p.userId, deletedAt: null }),
    SavedItem.aggregate([{ $match: { teacherId: new mongoose.Types.ObjectId(p.userId), deletedAt: null, kind: "upload" } }, { $group: { _id: null, bytes: { $sum: "$upload.sizeBytes" } } }]),
  ]);
  if (count >= maxItems() || (size[0]?.bytes ?? 0) + file.buffer.length > maxBytes()) {
    throw Object.assign(new AppError("Your saved work is full. Delete something and try again.", 409), { code: "quota_exceeded" });
  }
  const blobName = uploadBlobName({ teacherId: p.userId, sectionId: fields.sectionId, ext: detected.ext });
  const item = new SavedItem({
    schoolId: p.schoolId, teacherId: p.userId, sectionId: fields.sectionId, sectionLabel: fields.sectionLabel, kind: "upload", origin: "teacher_upload",
    status: "approved", title: fields.title, chapterId: fields.chapterId, chapterPath: fields.chapterPath,
    languages: ["en"],
    upload: {
      blobName, originalName: cleanName, mimeType: detected.mime, sizeBytes: file.buffer.length,
      sha256: crypto.createHash("sha256").update(file.buffer).digest("hex"),
      uploadKind: fields.uploadKind ?? "other", agentCanUse: fields.agentCanUse === true || fields.agentCanUse === "true",
    },
  });
  item.searchText = buildSearchText(item);
  const error = item.validateSync();
  if (error) throw error;
  await blob.putUpload(blobName, file.buffer, detected.mime);
  try {
    await item.save();
  } catch (e) {
    await blob.deleteUpload(blobName).catch(() => {});
    throw e;
  }
  return summary(item);
}

async function list(p, q) {
  const page = Math.max(1, Number(q.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(q.limit) || 20));
  const base = { teacherId: p.userId, schoolId: p.schoolId, deletedAt: null };
  const filter = { ...base };
  if (q.sectionId) filter.sectionId = String(q.sectionId);
  if (q.kind) filter.kind = { $in: String(q.kind).split(",") };
  if (q.chapterId) filter.chapterId = String(q.chapterId);
  if (q.status && q.status !== "shared") filter.status = q.status;
  // what the agent may read: only an upload the teacher ticked "let the agent use this" for
  if (q.agentCanUse === "true") { filter.kind = "upload"; filter["upload.agentCanUse"] = true; }
  const text = q.q ? String(q.q).normalize("NFC").toLowerCase().slice(0, 80) : "";
  if (text) filter.searchText = { $regex: escapeRegex(text) };
  if (q.status === "shared") {
    const shared = await ShareGrant.distinct("savedItemId", { teacherId: p.userId, revokedAt: null, $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }] });
    filter._id = { $in: shared };
  }
  const sorts = { newest: { createdAt: -1 }, oldest: { createdAt: 1 }, name: { title: 1 } };
  const sort = sorts[q.sort] ?? sorts.newest;
  const cursor = SavedItem.find(filter).sort(sort).skip((page - 1) * limit).limit(limit);
  if (q.sort === "name") cursor.collation({ locale: "en", strength: 2, numericOrdering: true });
  if (text) cursor.select("+searchText");
  const [rows, total, facetRows] = await Promise.all([
    cursor, SavedItem.countDocuments(filter),
    // aggregate does not cast ids the way find does
    SavedItem.aggregate([{ $match: { ...base, teacherId: new mongoose.Types.ObjectId(p.userId), ...(text ? { searchText: filter.searchText } : {}) } }, {
      $facet: { kind: [{ $group: { _id: "$kind", n: { $sum: 1 } } }], section: [{ $group: { _id: { id: "$sectionId", label: "$sectionLabel" }, n: { $sum: 1 } } }] },
    }]),
  ]);
  const counts = await activeShareCounts(rows.map((r) => r._id));
  const f = facetRows[0] ?? { kind: [], section: [] };
  return {
    items: rows.map((r) => summary(r, counts.get(String(r._id)) ?? 0, text ? snippetFor(r.searchText, text) : undefined)),
    total, page, limit,
    facets: {
      kind: f.kind.map((x) => ({ value: x._id, count: x.n })),
      section: f.section.map((x) => ({ id: x._id.id, label: x._id.label ?? null, count: x.n })),
    },
  };
}

async function detail(p, id) {
  const item = await ownItem(p, id);
  const grants = await ShareGrant.find({ savedItemId: item._id, teacherId: p.userId }).sort({ createdAt: -1 });
  const now = new Date();
  const active = grants.filter((g) => !g.revokedAt && (!g.expiresAt || g.expiresAt > now));
  const out = { ...summary(item, active.length), blocks: item.blocks ?? [], source: item.source ?? null, shares: { count: active.length, active: active.map(grantView) } };
  return out;
}

const grantView = (g) => ({
  id: String(g._id), audience: g.audience, access: g.access, language: g.language, granteeCount: g.granteeTeacherIds?.length ?? 0,
  include: { teacherNotes: g.include?.teacherNotes === true, answerKey: g.include?.answerKey === true, senderName: g.include?.senderName === true },
  expiresAt: g.expiresAt ?? null, revokedAt: g.revokedAt ?? null, createdAt: g.createdAt,
});

async function patch(p, id, body) {
  const item = await ownItem(p, id, { withText: true });
  if (item.origin === "teacher_upload" && ("kind" in body)) throw new AppError("Not allowed", 400);
  if (body.title !== undefined) { item.title = body.title; item.titleEdited = true; }
  if (body.sectionId !== undefined) { item.sectionId = body.sectionId; item.sectionLabel = body.sectionLabel ?? item.sectionLabel; }
  if (body.chapterId !== undefined) { item.chapterId = body.chapterId; item.chapterPath = body.chapterPath; item.chapterTitle = body.chapterTitle; }
  if (item.upload) {
    if (body.agentCanUse !== undefined) item.upload.agentCanUse = body.agentCanUse === true;
    if (body.uploadKind !== undefined) item.upload.uploadKind = body.uploadKind;
  } else if (body.agentCanUse !== undefined || body.uploadKind !== undefined) {
    throw new AppError("Only an upload has these settings", 400);
  }
  item.searchText = buildSearchText(item);
  await item.save();
  return summary(item);
}

// Soft delete with a 10 s undo; links stop at once because every read checks the item. Restoring revives them.
async function remove(p, id) {
  const item = await ownItem(p, id);
  item.deletedAt = new Date();
  await item.save();
  const links = await ShareGrant.countDocuments({ savedItemId: item._id, revokedAt: null });
  return { undoUntil: new Date(item.deletedAt.getTime() + C.DELETE_UNDO_SECONDS * 1000), linksTurnedOff: links, filesCannotBeRecalled: true };
}

async function restore(p, id) {
  if (!C.OBJECT_ID.test(String(id))) throw notFound();
  const item = await SavedItem.findOne({ _id: id, teacherId: p.userId, schoolId: p.schoolId, deletedAt: { $ne: null } });
  if (!item || Date.now() - item.deletedAt.getTime() > C.DELETE_UNDO_SECONDS * 1000) throw notFound();
  item.deletedAt = null;
  await item.save();
  return summary(item);
}

// The agent workspace deleted the entry this item came from: the item goes and every grant on it is turned off for good
// (a later restore must not bring a share back). Idempotent: nothing to remove is a success.
async function removeBySource(p, type, id) {
  const item = await SavedItem.findOne({ teacherId: p.userId, schoolId: p.schoolId, "source.type": String(type), "source.id": String(id) });
  if (!item) return { removed: false, grantsRevoked: 0 };
  const now = new Date();
  const revoked = await ShareGrant.updateMany({ savedItemId: item._id, revokedAt: null }, { $set: { revokedAt: now } });
  if (!item.deletedAt) { item.deletedAt = now; await item.save(); }
  return { removed: true, grantsRevoked: revoked.modifiedCount ?? 0 };
}

// A recipient's copy starts as a draft they own. They approve it, under their own name, before it can be used or shared.
async function approveCopy(p, id) {
  const item = await ownItem(p, id);
  if (item.origin !== "copied_from_share") throw new AppError("Only a copy of something shared with you is approved this way", 409);
  item.status = "approved";
  await item.save();
  return summary(item);
}

// a 10-minute, read-only download link for the owner's own upload
async function fileUrl(p, id) {
  const item = await ownItem(p, id);
  if (!item.upload || !blobBelongsTo(item.upload.blobName, p.userId)) throw new AppError("This item has no file", 404);
  return blob.getUploadReadUrl(item.upload.blobName, { downloadName: item.upload.originalName });
}

// Hard-delete rows past the undo window or past their retention. Per-item errors do not stop the sweep (R5).
async function purge(now = new Date()) {
  const cutoff = new Date(now.getTime() - C.PURGE_AFTER_HOURS * 3600 * 1000);
  const due = await SavedItem.find({ $or: [{ deletedAt: { $ne: null, $lte: cutoff } }, { "retention.expiresAt": { $ne: null, $lte: now } }] });
  const result = { purged: 0, failed: 0 };
  for (const item of due) {
    try {
      if (item.upload?.blobName) await blob.deleteUpload(item.upload.blobName);
      await ShareGrant.updateMany({ savedItemId: item._id, revokedAt: null }, { $set: { revokedAt: now } });
      await item.deleteOne();
      result.purged += 1;
    } catch (error) {
      result.failed += 1;
      console.error(`saved work purge failed for ${item._id}: ${error.message}`);
    }
  }
  return result;
}

module.exports = { removeBySource, approveCopy, config, promote, upload, list, detail, patch, remove, restore, fileUrl, purge, summary, grantView, ownItem, shareEnabled, whatsappEnabled };
