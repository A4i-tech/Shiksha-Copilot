// Client of the analytics provider (Superset): login, CSRF, session and database-id caches, SQL Lab,
// guest token and the one retry after an expired admin session. Everything that is specific to Superset stays here.
const axios = require("axios");
const analyticsConfig = require("../config/analytics.config");

// In-memory cache for the admin session, so a request does not need a full login.
let authCache = null; // { accessToken, csrfToken, cookieHeader, expiresAt }
let analyticsDbId = null;

const isConfigured = () => analyticsConfig.configured;

function authCacheValid() {
  return authCache && authCache.expiresAt > Date.now() + 30_000;
}

function resetAuth() {
  authCache = null;
}

async function getAuth() {
  if (authCacheValid()) return authCache;

  const { url, username, password, requestTimeoutMs } = analyticsConfig;
  const loginResp = await axios.post(`${url}/api/v1/security/login`, {
    username,
    password,
    provider: "db",
    refresh: false,
  }, { timeout: requestTimeoutMs });
  const accessToken = loginResp.data?.access_token;
  if (!accessToken) throw new Error("Superset admin login failed — no token returned");

  // Carry session cookie so Superset CSRF validation can find the session token
  const loginCookies = loginResp.headers["set-cookie"] || [];
  const cookieHeader = loginCookies.map((c) => c.split(";")[0]).join("; ");

  const csrfResp = await axios.get(`${url}/api/v1/security/csrf_token/`, {
    headers: { Authorization: `Bearer ${accessToken}`, Cookie: cookieHeader },
    timeout: requestTimeoutMs,
  });
  const csrfToken = csrfResp.data?.result;
  if (!csrfToken) throw new Error("Failed to get CSRF token from Superset");

  // Merge any new cookies set by csrf_token endpoint
  const csrfCookies = (csrfResp.headers["set-cookie"] || []).map((c) => c.split(";")[0]);
  const mergedCookies = [...loginCookies.map((c) => c.split(";")[0]), ...csrfCookies].join("; ");

  // Cache for 4 minutes (Superset JWT default expiry is 5 min)
  authCache = {
    accessToken,
    csrfToken,
    cookieHeader: mergedCookies,
    expiresAt: Date.now() + 4 * 60 * 1000,
  };
  return authCache;
}

// Runs call(auth) with the admin session. Logs in again and retries once when Superset answers 401.
async function withAuth(call) {
  const auth = await getAuth();
  try {
    return await call(auth);
  } catch (err) {
    if (err?.response?.status !== 401) throw err;
    resetAuth();
    return call(await getAuth());
  }
}

async function getAnalyticsDbId(auth) {
  if (analyticsDbId) return analyticsDbId;
  const { url, analyticsDbName, requestTimeoutMs } = analyticsConfig;
  const dbsResp = await axios.get(`${url}/api/v1/database/?q=(page_size:50)`, {
    headers: { Authorization: `Bearer ${auth.accessToken}` },
    timeout: requestTimeoutMs,
  });
  const id = dbsResp.data.result?.find((d) => d.database_name === analyticsDbName)?.id;
  if (!id) throw new Error(`${analyticsDbName} not found in Superset`);
  analyticsDbId = id;
  return id;
}

const sessionHeaders = (auth) => ({
  Authorization: `Bearer ${auth.accessToken}`,
  "X-CSRFToken": auth.csrfToken,
  Cookie: auth.cookieHeader,
  Referer: analyticsConfig.url,
});

// Runs a query on the analytics database through SQL Lab and returns the rows.
// Build `sqlQuery` from trusted text only.
async function runSql(sqlQuery) {
  const { url, sqlTimeoutMs } = analyticsConfig;
  const resp = await withAuth(async (auth) => axios.post(
    `${url}/api/v1/sqllab/execute/`,
    { database_id: await getAnalyticsDbId(auth), sql: sqlQuery, runAsync: false },
    { headers: sessionHeaders(auth), timeout: sqlTimeoutMs },
  ));
  return resp.data?.data ?? [];
}

// Asks for a short-lived guest token. payload is { user, resources, rls }.
async function createGuestToken(payload) {
  const { url, requestTimeoutMs } = analyticsConfig;
  const resp = await withAuth((auth) => axios.post(
    `${url}/api/v1/security/guest_token/`,
    payload,
    { headers: sessionHeaders(auth), timeout: requestTimeoutMs },
  ));
  const token = resp.data?.token;
  if (!token) throw new Error("No token in Superset guest_token response");
  return token;
}

// GET on the Superset REST API as the admin; returns the `result` of the response.
async function restGet(path) {
  const { url, requestTimeoutMs } = analyticsConfig;
  const resp = await withAuth((auth) => axios.get(`${url}/api/v1${path}`, { headers: { Authorization: `Bearer ${auth.accessToken}` }, timeout: requestTimeoutMs }));
  return resp.data.result;
}

// Chart names of the dashboard embedded under `uuid`, or null when the uuid is not an embedded dashboard.
async function getEmbeddedChartNames(uuid) {
  try {
    const embedded = await restGet(`/embedded_dashboard/${uuid}`);
    const charts = await restGet(`/dashboard/${embedded.dashboard_id}/charts`);
    return charts.map((chart) => chart.slice_name);
  } catch (err) {
    if (err?.response?.status === 404) return null;
    throw err;
  }
}

module.exports = { isConfigured, runSql, createGuestToken, restGet, getEmbeddedChartNames };
