const ProactiveSchoolConfig = require("../models/proactive.school.config.model");

exports.isEnabled = async (schoolId) => {
	if (process.env.PROACTIVE_ENABLED !== "true") return false;
	const config = await ProactiveSchoolConfig.findOne({ schoolId });
	return Boolean(config && config.enabled === true);
};
