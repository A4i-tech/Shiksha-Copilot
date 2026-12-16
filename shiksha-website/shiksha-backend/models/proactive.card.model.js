const mongoose = require("mongoose");
const { Schema } = mongoose;

const proactiveCardSchema = new Schema(
  {
    schoolId: { type: Schema.Types.ObjectId, required: true },
    teacherId: { type: Schema.Types.ObjectId, required: true },
    type: { type: String, enum: ["brief", "nudge", "context"], required: true },
    date: { type: String },
    slotId: { type: String },
    title: { type: String },
    whyText: { type: String },
    ruleId: { type: String },
    payload: { type: Schema.Types.Mixed },
    dedupeKey: { type: String, required: true },
    dismissed: { type: Boolean, default: false },
    keptOriginal: { type: Boolean, default: false },
    expireAt: { type: Date, expires: 0 },
  },
  { timestamps: true }
);

proactiveCardSchema.index({ dedupeKey: 1 }, { unique: true });
proactiveCardSchema.index({ teacherId: 1, date: 1 });

const ProactiveCard = mongoose.model("ProactiveCard", proactiveCardSchema);

module.exports = ProactiveCard;
