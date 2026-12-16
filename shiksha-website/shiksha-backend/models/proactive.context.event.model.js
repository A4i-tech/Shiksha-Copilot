const mongoose = require("mongoose");
const { Schema } = mongoose;

const proactiveContextEventSchema = new Schema(
  {
    schoolId: { type: Schema.Types.ObjectId, required: true },
    kind: { type: String, enum: ["shortened", "low-attendance", "rain"], required: true },
    date: { type: String },
    slotId: { type: String },
    sectionId: { type: String },
    expectedCount: { type: Number, min: 1, max: 200 },
    targetMinutes: { type: Number },
    reportedBy: { type: Schema.Types.ObjectId },
    dedupeKey: { type: String, required: true },
    expireAt: { type: Date, expires: 0 },
  },
  { timestamps: true }
);

proactiveContextEventSchema.index({ dedupeKey: 1 }, { unique: true });
proactiveContextEventSchema.index({ schoolId: 1, date: 1 });

const ProactiveContextEvent = mongoose.model("ProactiveContextEvent", proactiveContextEventSchema);

module.exports = ProactiveContextEvent;
