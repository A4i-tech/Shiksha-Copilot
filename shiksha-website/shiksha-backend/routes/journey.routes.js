// Identity contract for the agentic journey: a client logs in with an identifier and secret and
// resolves a token with /journey/me. The token is read from the Authorization header only.
//
//   POST /journey/login   { identifier, secret }  ->  { success, data: { token, user, permissions } }
//   GET  /journey/me      Authorization: Bearer   ->  { success, data: { user, permissions } }
//   POST /journey/logout  Authorization: Bearer   ->  { success }
//
// user = { id, name, phone, profile }; permissions = the user's grants, [{ permission, scopeType, dep }],
// as /auth/validate-otp returns them: a permission can apply to one school, a district or everything, so the scope
// is kept. agentic.journey.use is a SCHOOL permission: dep is the school id.
const express = require("express");
const asyncMiddleware = require("../middlewares/asyncMiddleware.js");
const AuthManager = require("../managers/auth.manager");
const { isAuthenticated } = require("../middlewares/auth.js");

const router = express.Router();
const authManager = new AuthManager();

const PHONE = /^\d{10}$/;
const PIN = /^\d{4}$/;
const INVALID = { success: false, message: "Invalid credentials" };

const contractUser = (u) => ({
  id: String(u._id),
  name: u.identity?.name ?? "",
  phone: u.identity?.phone ?? "",
  profile: u.profiles ?? {},
});
// T1: a teacher with no school cannot use journey (no school-scoped grant means no school id)
const NO_SCHOOL = {
  success: false,
  message: "Your account is not linked to a school. Ask your school admin to add you to a school, then sign in again.",
};
const hasSchool = (gs) => gs.some((g) => g.scopeType === "SCHOOL" && g.dep);
const grants = (permissions) =>
  (permissions ?? []).map((g) => ({ permission: g.permission, scopeType: g.scopeType, dep: g.dep == null ? null : String(g.dep) }));

// The contract carries the token as `Authorization: Bearer <token>`; the existing middleware
// takes the bare token, so normalise it for these routes only.
const bearer = (req, _res, next) => {
  const h = req.headers.authorization;
  if (h && /^Bearer\s/i.test(h)) req.headers.authorization = h.replace(/^Bearer\s+/i, "").trim();
  next();
};

router.post(
  "/journey/login",
  asyncMiddleware(async (req, res) => {
    const { identifier, secret } = req.body ?? {};
    // Shiksha is phone + 4-digit PIN and counts failed PINs per user. A client probing several
    // backends with one set of credentials must not burn PIN attempts, so anything that cannot
    // be a Shiksha credential is rejected here without touching the account.
    if (!PHONE.test(String(identifier)) || !PIN.test(String(secret))) return res.status(401).json(INVALID);

    // captchaToken is optional: once Shiksha asks for a CAPTCHA (after repeated failures, when it is configured), a
    // client that can solve one sends the token; a client that cannot shows the message and sends the user to Shiksha.
    const result = await authManager.validateOtp({ body: { phone: identifier, otp: secret, captchaToken: req.body?.captchaToken } });
    if (result.success) {
      const { token, user, permissions } = result.data;
      const gs = grants(permissions);
      if (!hasSchool(gs)) return res.status(403).json(NO_SCHOOL);
      return res.status(200).json({ success: true, data: { token, user: contractUser(user), permissions: gs } });
    }
    // the same mapping as /auth/validate-otp: a timed lock is 429 with Retry-After; the hard lock (an administrator
    // has to unlock) is 423 with no Retry-After, so a client does not wait for something that will not clear itself
    if (result.code === "LOGIN_LOCKED" && !result.data) return res.status(423).json({ success: false, message: result.message });
    if (result.code === "LOGIN_LOCKED" || result.code === "RECOVERY_LOCKED") {
      if (result.data?.retryAfterSeconds) res.set("Retry-After", String(result.data.retryAfterSeconds));
      return res.status(429).json({ success: false, message: result.message });
    }
    if (result.code === "CAPTCHA_REQUIRED") return res.status(403).json({ success: false, message: result.message });
    return res.status(401).json(INVALID);
  })
);

router.get(
  "/journey/me",
  bearer,
  isAuthenticated,
  asyncMiddleware(async (req, res) => {
    // isAuthenticated has already loaded the user and their grants: no second lookup, no school or profile-image work
    const gs = grants(req.permissions);
    if (!hasSchool(gs)) return res.status(403).json(NO_SCHOOL);
    return res.status(200).json({ success: true, data: { user: contractUser(req.user.toObject()), permissions: gs } });
  })
);

// Shiksha sessions are stateless: its own logout only discards the token on the client. This
// route exists so every platform answers the same call; it still checks the token is valid.
router.post(
  "/journey/logout",
  bearer,
  isAuthenticated,
  asyncMiddleware(async (_req, res) => res.status(200).json({ success: true }))
);

module.exports = router;
