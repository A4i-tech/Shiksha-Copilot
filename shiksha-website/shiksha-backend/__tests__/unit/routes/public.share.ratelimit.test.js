const request = require("supertest");
const express = require("express");

jest.mock("../../../managers/share.manager", () => ({ linkFileUrl: jest.fn().mockResolvedValue({ status: 404 }), resolveLink: jest.fn() }));

const app = express();
app.use("/api", require("../../../routes/public.share.routes"));
process.env.FEATURE_SHARE_ENABLED = "true";

describe("public share rate limits", () => {
  it("file and download are limited per IP, and the 429 still carries the safe headers", async () => {
    const token = "A".repeat(22);
    let last;
    for (let i = 0; i < 31; i += 1) last = await request(app).get(`/api/public/s/${token}/file`);
    expect(last.status).toBe(429);
    expect(last.headers["cache-control"]).toBe("no-store");
    expect(last.headers["x-robots-tag"]).toBe("noindex, nofollow");
  });
});
