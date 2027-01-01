const express = require("express");
const router = express.Router();
const asyncMiddleware = require("../middlewares/asyncMiddleware.js");
const { isAuthenticated, requirePermission } = require("../middlewares/auth.js");
const { requireProactiveEnabled } = require("../middlewares/proactive.enabled.js");
const proactiveController = require("../controllers/proactive.controller.js");
const {
	validateDateQuery,
	validateObjectIdParam,
	validatePrefs,
	validateMarkAbsent,
	validateAbsenceRange,
	validateRespond,
	validateContextEvent,
} = require("../validations/proactive.validation.js");

const teacher = [isAuthenticated, requirePermission("proactive.use")];
const enabledTeacher = [...teacher, requireProactiveEnabled];
const reporter = [isAuthenticated, requirePermission("proactive.context.report"), requireProactiveEnabled];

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

router.post("/proactive/absences", ...enabledTeacher, validateMarkAbsent, asyncMiddleware(proactiveController.markAbsent));

router.get(
	"/proactive/absences/mine",
	...enabledTeacher,
	validateAbsenceRange,
	asyncMiddleware(proactiveController.myAbsences)
);

router.get("/proactive/covers/:id", ...enabledTeacher, validateObjectIdParam, asyncMiddleware(proactiveController.getCover));

router.post(
	"/proactive/covers/:id/respond",
	...enabledTeacher,
	validateObjectIdParam,
	validateRespond,
	asyncMiddleware(proactiveController.respondCover)
);

router.post("/proactive/context-events", ...reporter, validateContextEvent, asyncMiddleware(proactiveController.reportContext));

module.exports = router;
