const mongoose = require("mongoose");
const C = require("../helper/saved.work.constants");

const { Schema } = mongoose;

const Bi = new Schema({ en: { type: String, maxlength: 4000 }, te: { type: String, maxlength: 4000 } }, { _id: false });
const BlockSchema = new Schema(
  {
    type: { type: String, enum: C.BLOCK_TYPES, required: true },
    role: { type: String, enum: C.BLOCK_ROLES, default: "content" }, // lets the server drop teacher notes and answer keys
    label: Bi,
    text: Bi,
    items: { type: [Bi], default: undefined },
  },
  { _id: false }
);

// retention is set at creation (design 4.4.2): approved work is kept until the teacher deletes it
const RetentionSchema = new Schema(
  {
    policy: { type: String, enum: C.RETENTION_POLICIES, default: "until_deleted" },
    expiresAt: { type: Date, default: null },
  },
  { _id: false }
);

// One collection for saved artefacts and the teacher's own uploads, listed together. It holds NO class record:
// the kind enum is the whole list of what can be saved here, and therefore of what can be shared.
const savedItemSchema = new Schema(
  {
    schoolId: { type: String, required: true, index: true },
    teacherId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    sectionId: { type: String, required: true, match: C.PATH_PART },
    sectionLabel: { type: String, maxlength: 40 },
    kind: { type: String, enum: C.KINDS, required: true },
    subtype: { type: String, maxlength: 40 },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    titleEdited: { type: Boolean, default: false },
    // chapter identity is chapter_id plus chapterPath, never an index path
    chapterId: { type: String, maxlength: 80 },
    chapterPath: { type: String, maxlength: 160 },
    chapterTitle: { type: String, maxlength: 160 },
    packVersion: { type: String, maxlength: 80 }, // the pedagogy pack version that grounded it (#892)
    status: {
      type: String,
      enum: C.STATUSES,
      default: "draft",
      validate: { validator(v) { return this.kind !== "upload" || v === "approved"; }, message: "An upload is always approved" },
    },
    origin: {
      type: String,
      enum: C.ORIGINS,
      required: true,
      // uploads are the teacher's own; nothing else can claim that origin
      validate: { validator(v) { return (this.kind === "upload") === (v === "teacher_upload"); }, message: "Only an upload has origin teacher_upload, and an upload always does" },
    },
    source: { type: { type: String, maxlength: 40 }, id: { type: String, maxlength: 120 }, _id: false },
    languages: { type: [String], enum: ["en", "te"], default: ["en"] },
    blocks: {
      type: [BlockSchema],
      default: undefined,
      validate: { validator(v) { return !v || (v.length <= 60 && (this.kind !== "upload" || v.length === 0)); }, message: "Up to 60 blocks, and an upload has none" },
    },
    searchText: { type: String, maxlength: 20000, select: false },
    upload: {
      required: [function needsFile() { return this.kind === "upload"; }, "An upload needs file details"],
      validate: { validator(v) { return !v || this.kind === "upload"; }, message: "Only an upload carries file details" },
      type: new Schema(
        {
          blobName: { type: String, required: true },
          originalName: { type: String, maxlength: 120 },
          mimeType: { type: String, required: true },
          sizeBytes: { type: Number, required: true, min: 0 },
          sha256: { type: String, required: true },
          uploadKind: { type: String, enum: C.UPLOAD_KINDS, default: "other" },
          agentCanUse: { type: Boolean, default: false },
        },
        { _id: false }
      ),
      default: undefined,
    },
    retention: { type: RetentionSchema, default: () => ({}) },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: "saved_items" }
);

savedItemSchema.index({ teacherId: 1, deletedAt: 1, createdAt: -1 });
savedItemSchema.index({ teacherId: 1, sectionId: 1, createdAt: -1 });
savedItemSchema.index(
  { teacherId: 1, "source.type": 1, "source.id": 1 },
  { unique: true, partialFilterExpression: { "source.id": { $exists: true } } }
);

module.exports = mongoose.models.SavedItem || mongoose.model("SavedItem", savedItemSchema);
module.exports.savedItemSchema = savedItemSchema;
