const flags = require("../proactive/flags");
const { schoolDependency } = require("../helper/permission.helper");

const notAvailable = (res) => res.status(404).json({ success: false, message: "Not available" });

const check = async (req, res, next) => {
	if (process.env.PROACTIVE_ENABLED !== "true") return notAvailable(res);
	let schoolId;
	try {
		schoolId = schoolDependency(req.user.roles);
	} catch (err) {
		if (err.statusCode !== 409) throw err;
		return res.status(403).json({ success: false, message: err.message });
	}
	if (!(await flags.isEnabled(schoolId))) return notAvailable(res);
	req.proactiveSchoolId = schoolId;
	next();
};

module.exports = { requireProactiveEnabled: (req, res, next) => check(req, res, next).catch(next) };
