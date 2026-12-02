const http = require("http");
const express = require("express");
const request = require("supertest");

jest.mock("../../../middlewares/auth.js", () => ({
	isAuthenticated: (req, res, next) => {
		if (req.headers["x-test-user"]) req.user = { _id: req.headers["x-test-user"] };
		req.permissions = [];
		next();
	},
}));

describe("presentation proxy X-User-ID", () => {
	let upstream;
	let seenHeaders;
	let app;

	beforeAll(async () => {
		upstream = http.createServer((req, res) => {
			seenHeaders = req.headers;
			res.setHeader("content-type", "application/json");
			res.end("[]");
		});
		await new Promise(resolve => upstream.listen(0, "127.0.0.1", resolve));
		process.env.LLM_API_BASE_URL = `http://127.0.0.1:${upstream.address().port}`;
		app = express();
		app.use("/api", require("../../../routes/presentation.routes.js"));
	});

	afterAll(() => new Promise(resolve => upstream.close(resolve)));

	beforeEach(() => { seenHeaders = undefined; });

	it("forwards the authenticated user's id to shiksha-api", async () => {
		await request(app).get("/api/presentation/jobs").set("X-Test-User", "64b7f0c2a1b2c3d4e5f60718").expect(200);
		expect(seenHeaders["x-user-id"]).toBe("64b7f0c2a1b2c3d4e5f60718");
	});

	it("overrides an X-User-ID supplied by the client", async () => {
		await request(app)
			.get("/api/presentation/jobs")
			.set("X-Test-User", "64b7f0c2a1b2c3d4e5f60718")
			.set("X-User-ID", "000000000000000000000000")
			.expect(200);
		expect(seenHeaders["x-user-id"]).toBe("64b7f0c2a1b2c3d4e5f60718");
	});

	it("never forwards a client-supplied X-User-ID when there is no authenticated user", async () => {
		await request(app).get("/api/presentation/jobs").set("X-User-ID", "64b7f0c2a1b2c3d4e5f60999").expect(200);
		expect(seenHeaders["x-user-id"]).toBeUndefined();
	});
});
