jest.mock("../../../middlewares/auth.js", () => ({
  isAuthenticated: (req, res, next) => next(),
  requirePermission: () => (req, res, next) => next(),
  requireUnscopedPermission: () => (req, res, next) => next(),
}));

const admin = require("../../../routes/admin.content.routes");
const curator = require("../../../routes/curator.content.routes");

const handlers = (router, path) =>
  router.stack.filter((layer) => layer.route?.path === path && layer.route.methods.post).flatMap((layer) => layer.route.stack.map((item) => item.handle));

const flagged = (handlerList) => {
  const req = {};
  handlerList.find((handle) => handle.name === "allowNewChapter")?.(req, {}, () => {});
  return req.createMissingChapter === true;
};

describe("createMissingChapter route flag", () => {
  it.each([
    "/admin/content/lesson-plans",
    "/admin/content/lesson-plans/bulk-upload",
    "/admin/content/resources",
    "/admin/content/resources/bulk-upload",
  ])("is set on the admin route %s", (path) => {
    expect(flagged(handlers(admin, path))).toBe(true);
  });

  it("is not set on any curator route", () => {
    const all = curator.stack.filter((layer) => layer.route).flatMap((layer) => layer.route.stack.map((item) => item.handle));

    expect(flagged(all)).toBe(false);
  });
});
