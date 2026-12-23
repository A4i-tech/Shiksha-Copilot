const http = require("http");
const express = require("express");
const request = require("supertest");

describe("health routes", () => {
  const saved = { ...process.env };
  let upstream;
  let app;

  const load = (target) => {
    process.env.LLM_API_BASE_URL = target;
    jest.resetModules();
    const healthRoutes = require("../../../routes/health.routes.js");
    app = express().use("/", healthRoutes).use("/api", healthRoutes);
  };

  beforeAll((done) => {
    upstream = http.createServer((req, res) => {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ path: req.url, build: "api-build" }));
    });
    upstream.listen(0, done);
  });

  afterAll((done) => { upstream.closeAllConnections(); upstream.close(done); });
  afterEach(() => {
    process.env = { ...saved };
  });

  it.each(["/health", "/api/health"])("%s returns the build", async (path) => {
    process.env.SHIKSHA_COPILOT_BUILD = "abc123";
    load("http://127.0.0.1:1");
    const res = await request(app).get(path);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "healthy", build: "abc123" });
  });

  it("returns a null build when unset", async () => {
    delete process.env.SHIKSHA_COPILOT_BUILD;
    load("http://127.0.0.1:1");
    const res = await request(app).get("/health");
    expect(res.body.build).toBeNull();
  });

  it.each(["/health-api", "/api/health-api"])("%s proxies to the upstream /health", async (path) => {
    load(`http://127.0.0.1:${upstream.address().port}`);
    const res = await request(app).get(path);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ path: "/health", build: "api-build" });
  });

  it("returns 503 when the upstream is down", async () => {
    load("http://127.0.0.1:1");
    const res = await request(app).get("/api/health-api");
    expect(res.status).toBe(503);
    expect(res.body.status).toBe("error");
  });
});
