const express = require("express");
const router = express.Router();
const asyncMiddleware = require("../middlewares/asyncMiddleware.js");
const { requireSchoolToken } = require("../middlewares/proactive.service.auth.js");
const proactiveSystemController = require("../controllers/proactive.system.controller.js");
const { validateStateQuery, validateEffects } = require("../validations/proactive.system.validation.js");

router.get("/proactive/system/state", requireSchoolToken, validateStateQuery, asyncMiddleware(proactiveSystemController.state));

router.post("/proactive/system/effects", requireSchoolToken, validateEffects, asyncMiddleware(proactiveSystemController.applyEffects));

module.exports = router;
