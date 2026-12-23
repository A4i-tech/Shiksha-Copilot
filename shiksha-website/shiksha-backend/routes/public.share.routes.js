const express = require("express");
const rateLimit = require("express-rate-limit");
const controller = require("../controllers/public.share.controller");

const router = express.Router();
const limiter = (limit) => rateLimit({ windowMs: 60 * 1000, limit, standardHeaders: true, legacyHeaders: false, message: "Too many requests. Try again in a minute.", handler: (req, res, next, options) => res.set(controller.HEADERS).status(options.statusCode).send(options.message) });

router.get("/public/s/:token", limiter(120), controller.page);
router.get("/public/s/:token/file", limiter(30), controller.file);
router.get("/public/s/:token/download", limiter(30), controller.download);

module.exports = router;
