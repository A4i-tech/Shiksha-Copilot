const express = require("express");
const router = express.Router();
const asyncMiddleware = require("../middlewares/asyncMiddleware.js");
const AnalyticsController = require("../controllers/analytics.controller.js");
const analyticsController = new AnalyticsController();
const { isAuthenticated, requirePermission, requireUnscopedPermission } = require("../middlewares/auth.js");
const { validateDistrictDrill } = require("../validations/analytics.validation.js");
const { validateBoardSave } = require("../validations/dashboard.validation.js");

router.get(
	"/analytics/config",
	asyncMiddleware(analyticsController.getUmamiConfig.bind(analyticsController))
);

router.get(
	"/analytics/sync-status",
	isAuthenticated,
	requirePermission("analytics.view"),
	asyncMiddleware(analyticsController.getSyncStatus.bind(analyticsController))
);

router.get(
	"/analytics/district-drill",
	isAuthenticated,
	requirePermission("analytics.view"),
	validateDistrictDrill,
	asyncMiddleware(analyticsController.getDistrictDrill.bind(analyticsController))
);

router.post(
	"/analytics/guest-token",
	isAuthenticated,
	requirePermission("analytics.view"),
	asyncMiddleware(analyticsController.createGuestToken.bind(analyticsController))
);

// Stays on the /superset path: operators call it by hand to override the board sync.
router.put(
	"/superset/boards",
	isAuthenticated,
	requireUnscopedPermission("role.manage"),
	validateBoardSave,
	asyncMiddleware(analyticsController.saveBoard.bind(analyticsController))
);

module.exports = router;
