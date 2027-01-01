const mongoose = require("mongoose");
const C = require("../helper/saved.work.constants");

const { Schema } = mongoose;

// A grant, not a link: audience, access, expiry, revoked flag and owner. A link audience also holds the SHA-256
// of its token (the token itself is shown once and never stored).
//
// There is deliberately NO field for views, opens, IPs, user agents or readers. Events about a grant stay in the
// owner's audit, and nothing here can feed a teacher-performance view. A test asserts it.
const shareGrantSchema = new Schema(
  {
    savedItemId: { type: Schema.Types.ObjectId, ref: "SavedItem", required: true },
    schoolId: { type: String, required: true },
    teacherId: { type: Schema.Types.ObjectId, ref: "User", required: true }, // the owner
    audience: { type: String, enum: C.AUDIENCES, default: "private", required: true },
    access: { type: String, enum: C.ACCESS_LEVELS, default: "view", required: true },
    granteeTeacherIds: {
      type: [Schema.Types.ObjectId],
      default: [],
      // audience "named": teachers of the same school; no other audience lists teachers
      validate: { validator(v) { return this.audience === "named" ? v.length > 0 : v.length === 0; }, message: "Only the named-people audience lists teachers, and it needs at least one" },
    },
    language: { type: String, enum: C.LANGUAGES, default: "both" },
    include: {
      type: new Schema({ teacherNotes: Boolean, answerKey: Boolean, senderName: Boolean }, { _id: false }),
      default: () => ({}),
    },
    tokenHash: {
      type: String,
      required: [function needsToken() { return this.audience === "link"; }, "A link grant needs a token hash"],
      validate: { validator(v) { return !v || this.audience === "link"; }, message: "Only a link grant has a token hash" },
    },
    expiresAt: { type: Date, default: null },
    revokedAt: { type: Date, default: null },
    // snapshots, so the owner's history survives a rename or a delete
    itemTitle: { type: String, maxlength: 120 },
    itemKind: { type: String, enum: C.KINDS },
    sectionLabel: { type: String, maxlength: 40 },
    retention: {
      type: new Schema(
        { policy: { type: String, enum: C.RETENTION_POLICIES, default: "until_deleted" }, expiresAt: { type: Date, default: null } },
        { _id: false }
      ),
      default: () => ({}),
    },
  },
  { timestamps: true, collection: "share_grants" }
);

shareGrantSchema.index({ teacherId: 1, createdAt: -1 });
shareGrantSchema.index({ savedItemId: 1, createdAt: -1 });
shareGrantSchema.index({ tokenHash: 1 }, { unique: true, partialFilterExpression: { tokenHash: { $type: "string" } } });
shareGrantSchema.index({ granteeTeacherIds: 1, revokedAt: 1 });
shareGrantSchema.index({ schoolId: 1, audience: 1, revokedAt: 1 });

module.exports = mongoose.models.ShareGrant || mongoose.model("ShareGrant", shareGrantSchema);
module.exports.shareGrantSchema = shareGrantSchema;
