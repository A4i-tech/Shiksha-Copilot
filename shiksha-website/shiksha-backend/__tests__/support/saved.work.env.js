// A real express app on an in-memory MongoDB with the real routes, managers and models. Only auth and blob storage are stand-ins.
const express = require("express");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const PERMS = ["agentic.journey.use", "saved-work.share", "saved-work.upload"];
const oid = () => new mongoose.Types.ObjectId();
const USERS = {
  lakshmi: { id: String(oid()), name: "Lakshmi Kumari", school: "school-1", perms: PERMS },
  ravi: { id: String(oid()), name: "Ravi Teja", school: "school-1", perms: PERMS },
  meena: { id: String(oid()), name: "Meena Rao", school: "school-1", perms: PERMS },
  other: { id: String(oid()), name: "Asha Dev", school: "school-2", perms: PERMS },
  viewer: { id: String(oid()), name: "No Share", school: "school-1", perms: ["agentic.journey.use"] },
};

let server;
async function start() {
  server = await MongoMemoryServer.create();
  await mongoose.connect(server.getUri());
  global.__users = USERS;
  const roleId = oid();
  await mongoose.connection.collection("roles").insertOne({ _id: roleId, name: "Teacher", scopeType: "SCHOOL", isDeleted: false, permissions: PERMS });
  // real user rows, so "teachers of this school" can be checked against the database
  await mongoose.connection.collection("users").insertMany(Object.values(USERS).map((u) => ({
    _id: new mongoose.Types.ObjectId(u.id), identity: { name: u.name, phone: "9000000000" }, roles: [{ role: roleId, dep: u.school }], isDeleted: false,
  })));
  const app = express();
  app.use(express.json());
  app.use("/api", require("../../routes/saved.item.routes"));
  app.use("/api", require("../../routes/share.routes"));
  app.use("/api", require("../../routes/public.share.routes"));
  app.use(require("../../middlewares/error.middleware"));
  return app;
}

// a developer's own .env must not change what these tests see: every setting the saved-work code reads starts unset
const SETTINGS = ["FEATURE_SHARE_ENABLED", "FEATURE_WHATSAPP_SHARE_ENABLED", "JOURNEY_TENANT_ID", "PUBLIC_SHARE_BASE_URL", "SHARE_LINK_TTL_DAYS", "SAVED_WORK_MAX_ITEMS", "SAVED_WORK_MAX_UPLOAD_MB"];

async function reset() {
  for (const name of SETTINGS) delete process.env[name];
  for (const name of ["saved_items", "share_grants"]) await mongoose.connection.collection(name).deleteMany({});
}

async function stop() {
  await mongoose.disconnect();
  await server?.stop();
}

const BLOCKS = [
  { type: "paragraph", role: "content", text: { en: "Pressure is force on an area.", te: "ఒత్తిడి అంటే వైశాల్యంపై బలం." } },
  { type: "list", role: "content", label: { en: "Key words" }, items: [{ en: "force" }, { en: "area" }] },
  { type: "paragraph", role: "teacher_note", text: { en: "TEACHER-ONLY NOTE" } },
  { type: "steps", role: "answer_key", label: { en: "Answer key" }, items: [{ en: "SECRET-ANSWER-KEY" }] },
];
const artefact = (over = {}) => ({
  kind: "explanation", subtype: "bag-straps", title: "Pressure, using bag straps", sectionId: "sec-8b", sectionLabel: "8B",
  chapterId: "ch1", chapterPath: "TS/8/science/en/ch11", chapterTitle: "Force and Pressure", packVersion: "2026.1", status: "approved",
  languages: ["en", "te"], blocks: BLOCKS, source: { type: "approval", id: `a-${Math.random().toString(36).slice(2)}` }, ...over,
});

module.exports = { USERS, start, reset, stop, artefact, BLOCKS, oid };
