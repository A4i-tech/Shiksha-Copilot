const express = require("express");
const rateLimit = require("express-rate-limit");
const asyncMiddleware = require("../middlewares/asyncMiddleware");
const { isAuthenticated, requirePermission } = require("../middlewares/auth");
const validateRequest = require("../validations/common.validation");
const { savedWorkUpload } = require("../middlewares/savedWorkUploadMiddleware");
const controller = require("../controllers/saved.item.controller");
const v = require("../validations/saved.work.validation");

const router = express.Router();
const use = requirePermission("agentic.journey.use");
// per user, per instance: with several instances the limit is looser than stated
const uploadLimiter = rateLimit({
  windowMs: 10 * 60 * 1000, limit: 20, keyGenerator: (req) => String(req.user._id),
  message: { success: false, message: "Too many uploads. Try again in a few minutes." }, standardHeaders: true, legacyHeaders: false,
});

// /config and /uploads are declared before /:id
router.get("/saved-items/config", isAuthenticated, use, controller.config);
router.post("/saved-items/uploads", isAuthenticated, requirePermission("saved-work.upload"), uploadLimiter, savedWorkUpload, validateRequest(v.uploadFields), controller.upload);
router.post("/saved-items", isAuthenticated, use, validateRequest(v.promote), controller.promote);
router.delete("/saved-items/by-source/:type/:id", isAuthenticated, use, controller.removeBySource);
router.get("/saved-items", isAuthenticated, use, validateRequest(v.listQuery, "query"), controller.list);
router.get("/saved-items/:id", isAuthenticated, use, controller.detail);
router.patch("/saved-items/:id", isAuthenticated, use, validateRequest(v.patch), controller.patch);
router.delete("/saved-items/:id", isAuthenticated, use, controller.remove);
router.post("/saved-items/:id/approve-copy", isAuthenticated, use, controller.approveCopy);
router.post("/saved-items/:id/restore", isAuthenticated, use, controller.restore);
router.get("/saved-items/:id/file", isAuthenticated, use, controller.file);

module.exports = router;
