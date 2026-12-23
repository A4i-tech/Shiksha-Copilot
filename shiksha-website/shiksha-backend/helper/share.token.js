// A share link is a capability for ONE artefact. It is 128 random bits, never a login token, and only its
// SHA-256 is stored, so a leaked database cannot be turned into working links.
const crypto = require("crypto");
const { TOKEN_SHAPE } = require("./saved.work.constants");

const newShareToken = () => crypto.randomBytes(16).toString("base64url");
const hashShareToken = (token) => crypto.createHash("sha256").update(String(token)).digest("hex");
const isShareTokenShape = (token) => typeof token === "string" && TOKEN_SHAPE.test(token);

// A JWT has two dots and is far longer than a link token; nothing shaped like one may ever sit in a share URL.
const looksLikeLoginToken = (text) => /eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/.test(String(text));

module.exports = { newShareToken, hashShareToken, isShareTokenShape, looksLikeLoginToken };
