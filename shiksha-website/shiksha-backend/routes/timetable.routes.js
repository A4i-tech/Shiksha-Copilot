const express = require("express");
const router = express.Router();
const asyncMiddleware = require("../middlewares/asyncMiddleware.js");
const timetableController = require("../controllers/timetable.controller.js");
const { validateTimetable } = require("../validations/timetable.validation.js");
const { isAuthenticated, requirePermission } = require("../middlewares/auth.js");

router.get(
	"/teacher/timetable",
	isAuthenticated,
	requirePermission("schedule.view"),
	asyncMiddleware(timetableController.get)
);

router.put(
	"/teacher/timetable",
	isAuthenticated,
	requirePermission("schedule.edit"),
	validateTimetable,
	asyncMiddleware(timetableController.put)
);

module.exports = router;
