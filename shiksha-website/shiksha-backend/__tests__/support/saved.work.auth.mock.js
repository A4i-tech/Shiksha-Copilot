// Stands in for middlewares/auth in route tests: the caller is named by the x-user header, with the grants of that user.
const mongoose = require("mongoose");

const deny = (res, status, message) => res.status(status).json({ success: false, message });

exports.isAuthenticated = (req, res, next) => {
  const user = global.__users?.[req.headers["x-user"]];
  if (!user) return deny(res, 401, "Access Denied");
  req.user = { _id: new mongoose.Types.ObjectId(user.id), identity: { name: user.name }, roles: [{ role: { scopeType: "SCHOOL", isDeleted: false }, dep: user.school }] };
  req.permissions = user.perms.map((permission) => ({ permission, scopeType: "SCHOOL", dep: user.school }));
  return next();
};

exports.requirePermission = (permission) => (req, res, next) =>
  req.permissions.some((g) => g.permission === permission) ? next() : deny(res, 403, "Access Denied!");
exports.requireAnyPermission = () => (req, res, next) => next();
exports.requireUnscopedPermission = () => (req, res, next) => next();
