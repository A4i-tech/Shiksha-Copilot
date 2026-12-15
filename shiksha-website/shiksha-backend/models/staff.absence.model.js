const mongoose = require("mongoose");
const { Schema } = mongoose;

const staffAbsenceSchema = new Schema(
  {
    schoolId: { type: Schema.Types.ObjectId, required: true },
    teacherId: { type: Schema.Types.ObjectId, required: true },
    markedBy: { type: Schema.Types.ObjectId },
    date: { type: String, required: true },
    periods: { type: [Number], default: [] },
    reasonCode: { type: String, enum: ["not_well", "personal", "training", "other"] },
  },
  { timestamps: true }
);

staffAbsenceSchema.index({ teacherId: 1, date: 1 }, { unique: true });
staffAbsenceSchema.index({ schoolId: 1, date: 1 });
staffAbsenceSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });

const StaffAbsence = mongoose.model("StaffAbsence", staffAbsenceSchema);

module.exports = StaffAbsence;
