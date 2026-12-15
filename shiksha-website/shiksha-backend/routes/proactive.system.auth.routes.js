const express = require("express");
const jwt = require("jsonwebtoken");
const asyncMiddleware = require("../middlewares/asyncMiddleware");
const flags = require("../proactive/flags");
const { requireServiceSecret } = require("../middlewares/proactive.service.auth");

const router = express.Router();

router.get(
	"/proactive/system/schools",
	requireServiceSecret,
	asyncMiddleware(async (req, res) => {
		const schoolIds = await flags.enabledSchoolIds();
		res.json({ success: true, data: schoolIds });
	})
);

router.post(
	"/proactive/system/token",
	requireServiceSecret,
	asyncMiddleware(async (req, res) => {
		const { schoolId } = req.body || {};
		if (!schoolId) return res.status(400).json({ success: false, message: "schoolId is required" });
		if (!(await flags.isEnabled(schoolId))) return res.status(404).json({ success: false, message: "Not found" });
		const token = jwt.sign(
			{ typ: "proactive-system", schoolId },
			process.env.PROACTIVE_TOKEN_SECRET,
			{ expiresIn: "15m" }
		);
		res.json({ success: true, data: { token } });
	})
);

module.exports = router;
