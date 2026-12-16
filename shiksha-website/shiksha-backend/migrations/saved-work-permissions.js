const Role = require("../models/role.model");

// Built-in roles reach existing databases only through a migration. Teacher and Power Teacher get the saved-work
// permissions; $addToSet makes a re-run a no-op.
const TEACHER_ROLE_IDS = ["7368696b7368615f74636872", "7368696b7368615f70777221"];

async function grantSavedWorkPermissions() {
  await Role.updateMany(
    { _id: { $in: TEACHER_ROLE_IDS }, isDeleted: false },
    { $addToSet: { permissions: { $each: ["saved-work.share", "saved-work.upload"] } } }
  );
}

module.exports = grantSavedWorkPermissions;
module.exports.TEACHER_ROLE_IDS = TEACHER_ROLE_IDS;
