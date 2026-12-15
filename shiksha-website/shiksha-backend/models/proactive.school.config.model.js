const mongoose = require("mongoose");

const proactiveSchoolConfigSchema = new mongoose.Schema(
	{
		schoolId: { type: mongoose.Schema.Types.ObjectId, required: true, unique: true },
		enabled: { type: Boolean, default: false },
		coverChannels: { type: [String], enum: ["in_app", "sms"], default: ["in_app"] },
	},
	{ timestamps: true }
);

const ProactiveSchoolConfig = mongoose.model("ProactiveSchoolConfig", proactiveSchoolConfigSchema);

module.exports = ProactiveSchoolConfig;
