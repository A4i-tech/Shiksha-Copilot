// Who is asking, from the verified request only. School scope is always present; nothing here reads a request body.
const { schoolDependency } = require("./permission.helper");

function workPrincipal(req) {
  return { userId: String(req.user._id), schoolId: String(schoolDependency(req.user.roles)), name: req.user.identity?.name ?? "" };
}

module.exports = { workPrincipal };
