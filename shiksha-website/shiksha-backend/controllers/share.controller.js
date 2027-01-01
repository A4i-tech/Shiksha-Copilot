const shares = require("../managers/share.manager");
const { ok, handle } = require("./saved.work.http");

module.exports = {
  create: handle(async (req, res, p) => ok(res, await shares.create(p, req, req.params.id, req.body), "Shared", 201)),
  listForItem: handle(async (req, res, p) => ok(res, await shares.listForItem(p, req.params.id))),
  change: handle(async (req, res, p) => ok(res, await shares.change(p, req, req.params.sid, req.body), "Changed")),
  revoke: handle(async (req, res, p) => ok(res, await shares.revoke(p, req.params.sid), "Revoked")),
  history: handle(async (req, res, p) => ok(res, await shares.history(p, req.query))),
  sharedWithMe: handle(async (req, res, p) => ok(res, await shares.sharedWithMe(p))),
  readShared: handle(async (req, res, p) => ok(res, await shares.readShared(p, req.params.gid))),
  sharedFile: handle(async (req, res, p) => ok(res, await shares.sharedFile(p, req.params.gid))),
  copy: handle(async (req, res, p) => ok(res, await shares.copy(p, req.params.gid, req.body), "Copied", 201)),
};
