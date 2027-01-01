const mongoose = require("mongoose");
const { Schema } = mongoose;

const proactiveSchoolConfigSchema = new Schema(
  {
    schoolId: { type: Schema.Types.ObjectId, required: true, unique: true },
    enabled: { type: Boolean, default: false },
    coverChannels: { type: [String], enum: ["in_app", "sms"], default: ["in_app"] },
  },
  { timestamps: true }
);

const ProactiveSchoolConfig = mongoose.model("ProactiveSchoolConfig", proactiveSchoolConfigSchema);

module.exports = ProactiveSchoolConfig;
