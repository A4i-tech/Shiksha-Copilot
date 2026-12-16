const mongoose = require("mongoose");
const { Schema } = mongoose;

const proactivePrefsSchema = new Schema(
  {
    teacherId: { type: Schema.Types.ObjectId, required: true, unique: true },
    mutedCardTypes: { type: [String], enum: ["brief", "nudge", "context"], default: [] },
  },
  { timestamps: true }
);

const ProactivePrefs = mongoose.model("ProactivePrefs", proactivePrefsSchema);

module.exports = ProactivePrefs;
