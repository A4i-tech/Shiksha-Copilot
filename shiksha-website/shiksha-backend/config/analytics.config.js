// Settings of the analytics provider (Superset today), read once when the server starts.
// The SUPERSET_* names stay until infra renames them together with the deployments.
const url = process.env.SUPERSET_URL;
const username = process.env.SUPERSET_ADMIN_USERNAME;
const password = process.env.SUPERSET_ADMIN_PASSWORD;

module.exports = Object.freeze({
  url,
  username,
  password,
  configured: Boolean(url && username && password),
  requestTimeoutMs: 10_000,
  sqlTimeoutMs: 30_000,
  analyticsDbName: "Analytics DB",
});
