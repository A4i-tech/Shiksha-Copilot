const crypto = require("crypto");
const { posix } = require("path");
const express = require("express");
const router = express.Router();
const { isAuthenticated } = require("../middlewares/auth.js");
const { createProxyMiddleware } = require("http-proxy-middleware");
const { hasPermission } = require("../helper/permission.helper.js");
const telemetry = require("../config/telemetry.identity");

const createPresentationProxy = target => createProxyMiddleware({
	target,
	changeOrigin: true,
	selfHandleResponse: false,
	proxyTimeout: 300_000,
	timeout: 310_000,
	on: {
		proxyReq: (proxyReq, req, res) => {
			if (!["GET", "HEAD"].includes(proxyReq.method) && !hasPermission(req.permissions, "presentation.generate.arbitrary")) {
				res.statusCode = 403;
				res.end("Forbidden");
				proxyReq.destroy();
				return;
			}
			if (req.user?._id) {
				proxyReq.setHeader("X-User-ID", String(req.user._id));
			} else {
				proxyReq.removeHeader("X-User-ID");
			}
		},
		// SSE only: unbuffered delivery costs throughput, and no-cache would defeat the download's own immutable ETag
		proxyRes: proxyRes => {
			if (proxyRes.headers["content-type"] === "text/event-stream") {
				proxyRes.headers["x-accel-buffering"] = "no";
				proxyRes.headers["cache-control"] = "no-cache";
			}
		}
	}
});

const RUNTIME_TOKEN_SECRET = crypto.randomBytes(32);
router.post("/presentation/events/token",
	isAuthenticated,
	(req, res, next) => {
		const userId = encodeURIComponent(String(req.user._id));
		const jobId = req.query.jobId && encodeURIComponent(String(req.query.jobId));
		const path = jobId ? `/presentation/events/${userId}/${jobId}` : `/presentation/events/pending/${userId}`;

		// generate runtime token usable to initiate SSE for 60s
		const iv = crypto.randomBytes(12);
		const cipher = crypto.createCipheriv("aes-256-gcm", RUNTIME_TOKEN_SECRET, iv);
		const encrypted = Buffer.concat([cipher.update(JSON.stringify({path, uid: String(req.user._id), exp: Date.now() + 60_000}), "utf8"), cipher.final()]);
		res.type("text/plain").send(Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64url"));
	},
);
router.get(
	"/presentation/events/:token",
	(req, res, next) => {
		// decrypt token to get path
		const raw = Buffer.from(req.params.token, "base64url");

		let path, exp, uid;
		try {
			const iv = raw.subarray(0, 12);
			const tag = raw.subarray(12, 28);
			const encrypted = raw.subarray(28);
			const decipher = crypto.createDecipheriv("aes-256-gcm", RUNTIME_TOKEN_SECRET, iv, { authTagLength: 16 });
			decipher.setAuthTag(tag);
			({path, exp, uid} = JSON.parse(Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8")));
		} catch {
			return res.sendStatus(400);
		}
		if (Date.now() > exp) return res.sendStatus(410);

		// this route has no isAuthenticated; the server-issued token carries the user (absent in tokens issued before deploy)
		if (uid) telemetry.setTelemetryUser(uid);
		req.url = path;
		next();
	},
	createPresentationProxy(process.env.LLM_API_BASE_URL)
);
// Upstream decodes paths, so guard the decoded path
router.use("/presentation", (req, res, next) => {
	let path;
	try {
		path = posix.normalize(decodeURIComponent(req.path));
	} catch {
		return res.status(400).send("Invalid URL encoding in the request path. Fix the path and try again.");
	}
	if (/^\/events(\/|$)/i.test(path)) return res.sendStatus(404);
	next();
});
router.use(
	"/presentation",
	isAuthenticated,
	createPresentationProxy(process.env.LLM_API_BASE_URL + "/presentation")
);

module.exports = router;
