const items = require("../managers/saved.item.manager");
const { ok, handle } = require("./saved.work.http");

module.exports = {
  config: handle(async (req, res) => ok(res, items.config())),
  promote: handle(async (req, res, p) => {
    const r = await items.promote(p, req.body);
    return ok(res, r, r.created ? "Saved" : "Updated", r.created ? 201 : 200);
  }),
  upload: handle(async (req, res, p) =>
    ok(res, await items.upload(p, { file: req.file, detected: req.detected, cleanName: req.cleanFileName, fields: req.body }), "Added", 201)),
  list: handle(async (req, res, p) => ok(res, await items.list(p, req.query))),
  detail: handle(async (req, res, p) => ok(res, await items.detail(p, req.params.id))),
  patch: handle(async (req, res, p) => ok(res, await items.patch(p, req.params.id, req.body))),
  remove: handle(async (req, res, p) => ok(res, await items.remove(p, req.params.id), "Deleted")),
  restore: handle(async (req, res, p) => ok(res, await items.restore(p, req.params.id), "Restored")),
  removeBySource: handle(async (req, res, p) => ok(res, await items.removeBySource(p, req.params.type, req.params.id), "Removed")),
  approveCopy: handle(async (req, res, p) => ok(res, await items.approveCopy(p, req.params.id), "Approved")),
  file: handle(async (req, res, p) => ok(res, await items.fileUrl(p, req.params.id))),
};
