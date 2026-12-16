const crypto = require("crypto");
const jwt = require("jsonwebtoken");

const enabled = () => process.env.PROACTIVE_ENABLED === "true";

const unauthorized = (res) => res.status(401).json({ success: false, message: "Access Denied" });

const notFound = (res) => res.status(404).json({ success: false, message: "Not found" });

const bearer = (req) => {
	const { authorization } = req.headers;
	if (!authorization) return null;
	return authorization.replace(/^Bearer /i, "");
};

exports.requireServiceSecret = (req, res, next) => {
	if (!enabled()) return notFound(res);
	const provided = bearer(req);
	const secret = process.env.PROACTIVE_SERVICE_SECRET;
	if (!secret || !provided) return unauthorized(res);
	const a = Buffer.from(provided);
	const b = Buffer.from(secret);
	if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return unauthorized(res);
	next();
};

exports.requireSchoolToken = (req, res, next) => {
	if (!enabled()) return notFound(res);
	const token = bearer(req);
	if (!token) return unauthorized(res);
	jwt.verify(token, process.env.PROACTIVE_TOKEN_SECRET, (err, payload) => {
		if (err) return unauthorized(res);
		if (payload.typ !== "proactive-system" || !payload.schoolId) return unauthorized(res);
		req.proactiveSchoolId = payload.schoolId;
		next();
	});
};
