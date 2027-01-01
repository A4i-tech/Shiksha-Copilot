const mongoose = require("mongoose");
const { Schema } = mongoose;

const coverAssignmentSchema = new Schema(
  {
    schoolId: { type: Schema.Types.ObjectId, required: true },
    absenceId: { type: Schema.Types.ObjectId, required: true },
    slotId: { type: String, required: true },
    date: { type: String, required: true },
    period: { type: Number, required: true },
    sectionId: { type: String },
    subject: { type: String },
    originalTeacherId: { type: Schema.Types.ObjectId },
    substituteId: { type: Schema.Types.ObjectId, default: null },
    status: { type: String, enum: ["proposed", "accepted", "unavailable", "open"] },
    active: { type: Boolean },
    skipIds: { type: [Schema.Types.ObjectId], select: false },
    version: { type: Number, default: 0 },
    expireAt: { type: Date, expires: 0 },
  },
  { timestamps: true }
);

coverAssignmentSchema.index({ absenceId: 1, slotId: 1 }, { unique: true });
coverAssignmentSchema.index(
  { substituteId: 1, date: 1, period: 1 },
  { unique: true, partialFilterExpression: { active: true } }
);
coverAssignmentSchema.index({ schoolId: 1, date: 1 });

const CoverAssignment = mongoose.model("CoverAssignment", coverAssignmentSchema);

module.exports = CoverAssignment;
