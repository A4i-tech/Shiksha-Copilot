const express = require("express");
const router = express.Router();
const asyncMiddleware = require("../middlewares/asyncMiddleware.js");
const timetableController = require("../controllers/timetable.controller.js");
const { validateTimetable } = require("../validations/timetable.validation.js");
const { isAuthenticated, requirePermission } = require("../middlewares/auth.js");

router.get(
	"/timetable/mine",
	isAuthenticated,
	requirePermission("schedule.view"),
	asyncMiddleware(timetableController.get)
);

router.put(
	"/timetable/mine",
	isAuthenticated,
	requirePermission("schedule.edit"),
	validateTimetable,
	asyncMiddleware(timetableController.put)
);

module.exports = router;
