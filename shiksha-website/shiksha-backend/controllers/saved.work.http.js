// Shared plumbing for the saved-work controllers: the verified principal, and error codes in the body.
const asyncMiddleware = require("../middlewares/asyncMiddleware");
const AppError = require("../helper/app.error");
const formatApiReponse = require("../helper/response");
const { workPrincipal } = require("../helper/saved.work.principal");

const ok = (res, data, message = "OK", status = 200) => res.status(status).json(formatApiReponse(true, message, data));

// AppError with a machine `code` (item_not_approved, language_not_available, quota_exceeded...) keeps it in the body
const handle = (fn) => asyncMiddleware(async (req, res) => {
  try {
    await fn(req, res, workPrincipal(req));
  } catch (error) {
    if (error instanceof AppError && error.code) {
      return res.status(error.statusCode).json(formatApiReponse(false, error.message, error.available ? { available: error.available } : null, error.code));
    }
    throw error;
  }
});

module.exports = { ok, handle };
