const express = require("express");
const { isAuthenticated, requirePermission } = require("../middlewares/auth");
const validateRequest = require("../validations/common.validation");
const controller = require("../controllers/share.controller");
const v = require("../validations/saved.work.validation");

const router = express.Router();
const use = requirePermission("agentic.journey.use");
const share = requirePermission("saved-work.share");

router.post("/saved-items/:id/shares", isAuthenticated, share, validateRequest(v.shareCreate), controller.create);
router.get("/saved-items/:id/shares", isAuthenticated, share, controller.listForItem);
router.get("/shares", isAuthenticated, share, validateRequest(v.historyQuery, "query"), controller.history);
router.patch("/shares/:sid", isAuthenticated, share, validateRequest(v.shareChange), controller.change);
// stopping a share never needs the feature flag or the share permission: the owner can always turn it off
router.post("/shares/:sid/revoke", isAuthenticated, use, controller.revoke);

router.get("/shared-with-me", isAuthenticated, share, controller.sharedWithMe);
router.get("/shared-with-me/:gid", isAuthenticated, share, controller.readShared);
router.get("/shared-with-me/:gid/file", isAuthenticated, share, controller.sharedFile);
router.post("/shared-with-me/:gid/copy", isAuthenticated, share, validateRequest(v.copyBody), controller.copy);

module.exports = router;
