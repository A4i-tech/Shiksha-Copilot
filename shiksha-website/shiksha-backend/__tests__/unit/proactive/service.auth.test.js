process.env.JWT_SECRET = "test-jwt-secret";
process.env.PROACTIVE_SERVICE_SECRET = "test-service-secret";
process.env.PROACTIVE_TOKEN_SECRET = "test-token-secret";
process.env.PROACTIVE_ENABLED = "true";

const express = require("express");
const request = require("supertest");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const { setupTestDB, closeTestDB } = require("../../setup/db.setup");
const ProactiveSchoolConfig = require("../../../models/proactive.school.config.model");
const User = require("../../../models/user.model");
const { requireServiceSecret, requireSchoolToken } = require("../../../middlewares/proactive.service.auth");
const proactiveSystemAuthRoutes = require("../../../routes/proactive.system.auth.routes");
const timetableRoutes = require("../../../routes/timetable.routes");

const schoolA = new mongoose.Types.ObjectId();
const schoolB = new mongoose.Types.ObjectId();

const app = express();
app.use(express.json());
app.use("/api", proactiveSystemAuthRoutes);
// a system route that only a school token may call, until T6-22 adds the real ones
app.get("/api/proactive/system/guard", requireSchoolToken, (req, res) =>
	res.json({ success: true, data: { schoolId: req.proactiveSchoolId } })
);
app.use("/api", timetableRoutes);
app.use((err, req, res, next) => res.status(500).json({ success: false, message: err.message }));

const secret = () => ({ Authorization: `Bearer ${process.env.PROACTIVE_SERVICE_SECRET}` });

const enableSchool = async (schoolId) => {
	await ProactiveSchoolConfig.create({ schoolId, enabled: true });
};

beforeAll(async () => {
	const c = await setupTestDB();
	await mongoose.connect(`mongodb://${c.host}:${c.port}/proactive`);
});

beforeEach(async () => {
	await ProactiveSchoolConfig.deleteMany({});
	process.env.PROACTIVE_ENABLED = "true";
});

afterAll(async () => {
	await closeTestDB();
	await mongoose.disconnect();
});

describe("proactive service auth", () => {
	it("rejects a missing or wrong service secret with 401", async () => {
		const noHeader = await request(app).get("/api/proactive/system/schools");
		expect(noHeader.status).toBe(401);

		const wrongGet = await request(app)
			.get("/api/proactive/system/schools")
			.set("Authorization", "Bearer wrong-secret");
		expect(wrongGet.status).toBe(401);

		const wrongPost = await request(app)
			.post("/api/proactive/system/token")
			.set("Authorization", "Bearer wrong-secret")
			.send({ schoolId: String(schoolA) });
		expect(wrongPost.status).toBe(401);
	});

	it("answers 404 on every guard when the feature flag is off", async () => {
		process.env.PROACTIVE_ENABLED = "false";

		const get = await request(app).get("/api/proactive/system/schools").set(secret());
		expect(get.status).toBe(404);

		const post = await request(app)
			.post("/api/proactive/system/token")
			.set(secret())
			.send({ schoolId: String(schoolA) });
		expect(post.status).toBe(404);

		const guard = await request(app)
			.get("/api/proactive/system/guard")
			.set("Authorization", "Bearer some-token");
		expect(guard.status).toBe(404);
	});

	it("refuses a token for a school whose flag is off with 404", async () => {
		await ProactiveSchoolConfig.create({ schoolId: schoolB, enabled: false });

		const off = await request(app)
			.post("/api/proactive/system/token")
			.set(secret())
			.send({ schoolId: String(schoolB) });
		expect(off.status).toBe(404);

		const missing = await request(app)
			.post("/api/proactive/system/token")
			.set(secret())
			.send({ schoolId: String(new mongoose.Types.ObjectId()) });
		expect(missing.status).toBe(404);
	});

	it("lists only the enabled school ids", async () => {
		await enableSchool(schoolA);
		await ProactiveSchoolConfig.create({ schoolId: schoolB, enabled: false });

		const res = await request(app).get("/api/proactive/system/schools").set(secret());

		expect(res.status).toBe(200);
		expect(res.body.data).toEqual([String(schoolA)]);
	});

	it("mints a 15-minute token carrying only the requested school", async () => {
		await enableSchool(schoolA);

		const res = await request(app)
			.post("/api/proactive/system/token")
			.set(secret())
			.send({ schoolId: String(schoolA) });

		expect(res.status).toBe(200);
		const token = res.body.data.token;
		const payload = jwt.decode(token);
		expect(payload.typ).toBe("proactive-system");
		expect(payload.schoolId).toBe(String(schoolA));
		expect(payload).not.toHaveProperty("_id");
		expect(payload).not.toHaveProperty("phone");
		expect(Object.keys(payload).sort()).toEqual(["exp", "iat", "schoolId", "typ"]);

		const guard = await request(app).get("/api/proactive/system/guard").set("Authorization", `Bearer ${token}`);
		expect(guard.status).toBe(200);
		expect(guard.body.data.schoolId).toBe(String(schoolA));
	});

	it("rejects an expired school token with 401", async () => {
		const token = jwt.sign(
			{ typ: "proactive-system", schoolId: String(schoolA) },
			process.env.PROACTIVE_TOKEN_SECRET,
			{ expiresIn: "-10s" }
		);

		const res = await request(app).get("/api/proactive/system/guard").set("Authorization", `Bearer ${token}`);

		expect(res.status).toBe(401);
	});

	it("rejects a school token with no exp with 401", async () => {
		await enableSchool(schoolA);
		const token = jwt.sign({ typ: "proactive-system", schoolId: String(schoolA) }, process.env.PROACTIVE_TOKEN_SECRET);

		const res = await request(app).get("/api/proactive/system/guard").set("Authorization", `Bearer ${token}`);

		expect(res.status).toBe(401);
	});

	it("refuses a school token for a school that is not enabled with 404", async () => {
		const token = jwt.sign({ typ: "proactive-system", schoolId: String(schoolB) }, process.env.PROACTIVE_TOKEN_SECRET, { expiresIn: "5m" });

		const res = await request(app).get("/api/proactive/system/guard").set("Authorization", `Bearer ${token}`);

		expect(res.status).toBe(404);
	});

	it("refuses a user JWT on a school-token route with 401", async () => {
		const user = new User({ _id: new mongoose.Types.ObjectId() });
		const userToken = user.generateAuthToken();

		const res = await request(app).get("/api/proactive/system/guard").set("Authorization", `Bearer ${userToken}`);

		expect(res.status).toBe(401);
	});

	it("is refused by isAuthenticated on /api/teacher/timetable", async () => {
		await enableSchool(schoolA);
		const mint = await request(app)
			.post("/api/proactive/system/token")
			.set(secret())
			.send({ schoolId: String(schoolA) });
		const token = mint.body.data.token;

		const res = await request(app).get("/api/teacher/timetable").set("Authorization", `Bearer ${token}`);

		expect(res.status).toBe(401);
	});
});
