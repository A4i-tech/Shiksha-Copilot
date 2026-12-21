const Joi = require("joi");
const C = require("../helper/saved.work.constants");

const oid = Joi.string().pattern(C.OBJECT_ID);
const part = Joi.string().pattern(C.PATH_PART);
const bi = Joi.object({ en: Joi.string().max(4000).allow(""), te: Joi.string().max(4000).allow("") }).unknown(false);
const block = Joi.object({
  type: Joi.string().valid(...C.BLOCK_TYPES).required(),
  role: Joi.string().valid(...C.BLOCK_ROLES),
  label: bi, text: bi, items: Joi.array().items(bi).max(60),
}).unknown(false);

// journey-ai promotes an approved artefact. No user, school or tenant field exists here: scope is the verified caller.
const promote = Joi.object({
  kind: Joi.string().required(),
  subtype: Joi.string().max(40),
  title: Joi.string().trim().min(1).max(120).required(),
  sectionId: part.required(),
  sectionLabel: Joi.string().max(40),
  chapterId: Joi.string().max(80),
  chapterPath: Joi.string().max(160),
  chapterTitle: Joi.string().max(160),
  packVersion: Joi.string().max(80),
  status: Joi.string().valid(...C.STATUSES),
  languages: Joi.array().items(Joi.string().valid("en", "te")).min(1).max(2),
  blocks: Joi.array().items(block).max(60),
  source: Joi.object({ type: Joi.string().max(40).required(), id: Joi.string().max(120).required() }),
  retention: Joi.object({ policy: Joi.string().valid(...C.RETENTION_POLICIES), expiresAt: Joi.date().iso().allow(null) }),
}).unknown(false);

const kindList = Joi.string().pattern(new RegExp(`^(${C.KINDS.join("|")})(,(${C.KINDS.join("|")}))*$`));
const listQuery = Joi.object({
  q: Joi.string().max(80).allow(""), sort: Joi.string().valid("newest", "oldest", "name"), kind: kindList, sectionId: part, chapterId: Joi.string().max(80),
  status: Joi.string().valid("draft", "approved", "shared"), agentCanUse: Joi.string().valid("true"), page: Joi.number().integer().min(1), limit: Joi.number().integer().min(1).max(50),
}).unknown(false);

const patch = Joi.object({
  title: Joi.string().trim().min(1).max(120), sectionId: part, sectionLabel: Joi.string().max(40),
  chapterId: Joi.string().max(80), chapterPath: Joi.string().max(160), chapterTitle: Joi.string().max(160),
  agentCanUse: Joi.boolean(), uploadKind: Joi.string().valid(...C.UPLOAD_KINDS),
}).min(1).unknown(false);

// multipart text fields arrive as strings
const uploadFields = Joi.object({
  title: Joi.string().trim().min(1).max(120).required(), sectionId: part.required(), sectionLabel: Joi.string().max(40),
  uploadKind: Joi.string().valid(...C.UPLOAD_KINDS), agentCanUse: Joi.string().valid("true", "false"),
  chapterId: Joi.string().max(80), chapterPath: Joi.string().max(160),
}).unknown(false);

const include = Joi.object({ teacherNotes: Joi.boolean(), answerKey: Joi.boolean(), senderName: Joi.boolean() }).unknown(false);
const shareCreate = Joi.object({
  audience: Joi.string().valid(...C.AUDIENCES).required(), access: Joi.string().valid(...C.ACCESS_LEVELS), language: Joi.string().valid(...C.LANGUAGES),
  include, expiresAt: Joi.date().iso().allow(null), granteeTeacherIds: Joi.array().items(oid).max(50),
}).unknown(false);
const shareChange = Joi.object({
  audience: Joi.string().valid(...C.AUDIENCES), access: Joi.string().valid(...C.ACCESS_LEVELS), language: Joi.string().valid(...C.LANGUAGES),
  include, expiresAt: Joi.date().iso().allow(null), granteeTeacherIds: Joi.array().items(oid).max(50),
}).min(1).unknown(false);
const copyBody = Joi.object({ sectionId: part.required(), sectionLabel: Joi.string().max(40) }).unknown(false);
const historyQuery = Joi.object({ page: Joi.number().integer().min(1), limit: Joi.number().integer().min(1).max(50) }).unknown(false);

module.exports = { promote, listQuery, patch, uploadFields, shareCreate, shareChange, copyBody, historyQuery };
