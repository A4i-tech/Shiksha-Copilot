const express = require("express");
const router = express.Router();
const asyncMiddleware = require("../middlewares/asyncMiddleware.js");
const { isAuthenticated, requirePermission } = require("../middlewares/auth.js");
const { requireProactiveEnabled } = require("../middlewares/proactive.enabled.js");
const proactiveController = require("../controllers/proactive.controller.js");
const { validateDateQuery, validateObjectIdParam, validatePrefs } = require("../validations/proactive.validation.js");

const teacher = [isAuthenticated, requirePermission("proactive.use")];
const enabledTeacher = [...teacher, requireProactiveEnabled];

router.get("/proactive/config", ...teacher, asyncMiddleware(proactiveController.config));

router.get("/proactive/home", ...enabledTeacher, validateDateQuery, asyncMiddleware(proactiveController.home));

router.post(
	"/proactive/cards/:id/dismiss",
	...enabledTeacher,
	validateObjectIdParam,
	asyncMiddleware(proactiveController.dismissCard)
);

router.post(
	"/proactive/cards/:id/keep-original",
	...enabledTeacher,
	validateObjectIdParam,
	asyncMiddleware(proactiveController.keepOriginal)
);

router.get("/proactive/prefs", ...enabledTeacher, asyncMiddleware(proactiveController.getPrefs));

router.put("/proactive/prefs", ...enabledTeacher, validatePrefs, asyncMiddleware(proactiveController.putPrefs));

router.get("/proactive/inbox", ...enabledTeacher, asyncMiddleware(proactiveController.inbox));

router.post(
	"/proactive/inbox/:id/read",
	...enabledTeacher,
	validateObjectIdParam,
	asyncMiddleware(proactiveController.markRead)
);

router.get("/proactive/calendar", ...enabledTeacher, validateDateQuery, asyncMiddleware(proactiveController.calendar));

module.exports = router;
