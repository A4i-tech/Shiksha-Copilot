const crypto = require("crypto");

const sectionId = (schoolId, board, medium, cls, section = "A", subject) =>
  "sec_" + crypto.createHash("sha256").update(`${schoolId}|${board}|${medium}|${cls}|${section}|${subject}`).digest("hex").slice(0, 16);

module.exports = { sectionId };
