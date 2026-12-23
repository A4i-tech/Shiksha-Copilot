const mongoose = require("mongoose");
const ProactiveSchoolConfig = require("../models/proactive.school.config.model");

exports.isEnabled = async (schoolId) => {
	if (process.env.PROACTIVE_ENABLED !== "true") return false;
	if (!mongoose.isValidObjectId(schoolId)) return false;
	const config = await ProactiveSchoolConfig.findOne({ schoolId }).lean();
	return config?.enabled === true;
};

exports.enabledSchoolIds = async () => {
	if (process.env.PROACTIVE_ENABLED !== "true") return [];
	const configs = await ProactiveSchoolConfig.find({ enabled: true }).select("schoolId").lean();
	return configs.map((c) => String(c.schoolId));
};
