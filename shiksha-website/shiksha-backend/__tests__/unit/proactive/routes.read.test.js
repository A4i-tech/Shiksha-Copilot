process.env.JWT_SECRET = "test-jwt-secret";
process.env.PROACTIVE_ENABLED = "true";

const express = require("express");
const request = require("supertest");
const mongoose = require("mongoose");
const { setupTestDB, closeTestDB } = require("../../setup/db.setup");

const DATE = "2026-12-17";
const schoolA = new mongoose.Types.ObjectId();
const schoolB = new mongoose.Types.ObjectId();

let app;
let models;
let teacherRole;

beforeAll(async () => {
	const c = await setupTestDB();
	await mongoose.connect(`mongodb://${c.host}:${c.port}/proactive_routes_read`);
	// models load after the connection opens, so their unique indexes build
	models = {
		User: require("../../../models/user.model"),
		Role: require("../../../models/role.model"),
		ProactiveSchoolConfig: require("../../../models/proactive.school.config.model"),
		ProactiveCard: require("../../../models/proactive.card.model"),
		ProactiveNotification: require("../../../models/proactive.notification.model"),
		ProactivePrefs: require("../../../models/proactive.prefs.model"),
		CoverAssignment: require("../../../models/cover.assignment.model"),
	};
	const proactiveRoutes = require("../../../routes/proactive.routes");
	const errorMiddleware = require("../../../middlewares/error.middleware");
	const { requestContext } = require("../../../config/telemetry.identity");
	app = express();
	app.use(requestContext);
	app.use(express.json());
	app.use("/api", proactiveRoutes);
	app.use(errorMiddleware);
});

beforeEach(async () => {
	process.env.PROACTIVE_ENABLED = "true";
	await Promise.all(Object.values(models).map((m) => m.deleteMany({})));
	teacherRole = await models.Role.create({ name: "Proactive Test Teacher", scopeType: "SCHOOL", permissions: ["proactive.use"] });
});

afterAll(async () => {
	await closeTestDB();
	await mongoose.disconnect();
});

const mkTeacher = (school, phone) =>
	models.User.create({
		identity: { name: `Teacher ${phone}`, phone },
		roles: [{ role: teacherRole._id, dep: school }],
		profiles: { teacher: { classes: [] } },
	});

const auth = (user) => ({ Authorization: `Bearer ${user.generateAuthToken()}` });
const enableSchool = (schoolId) => models.ProactiveSchoolConfig.create({ schoolId, enabled: true });

const mkCard = (school, teacher, extra) =>
	models.ProactiveCard.create({ schoolId: school, teacherId: teacher._id, date: DATE, title: "Card", ...extra });

describe("proactive teacher read routes", () => {
	it("answers 404 on every teacher route when the env switch is off", async () => {
		await enableSchool(schoolA);
		const t = await mkTeacher(schoolA, "1");
		process.env.PROACTIVE_ENABLED = "false";

		for (const path of [`/api/proactive/home?date=${DATE}`, "/api/proactive/inbox", "/api/proactive/prefs", `/api/proactive/calendar?date=${DATE}`]) {
			const res = await request(app).get(path).set(auth(t));
			expect(res.status).toBe(404);
		}

		const cfg = await request(app).get("/api/proactive/config").set(auth(t));
		expect(cfg.status).toBe(200);
		expect(cfg.body.data).toEqual({ enabled: false });
	});

	it("answers 404 for a school whose flag is off or missing, and config says false", async () => {
		await models.ProactiveSchoolConfig.create({ schoolId: schoolB, enabled: false });
		const off = await mkTeacher(schoolB, "2");
		const missing = await mkTeacher(schoolA, "3");

		for (const t of [off, missing]) {
			const home = await request(app).get(`/api/proactive/home?date=${DATE}`).set(auth(t));
			expect(home.status).toBe(404);
			const cfg = await request(app).get("/api/proactive/config").set(auth(t));
			expect(cfg.body.data).toEqual({ enabled: false });
		}
	});

	it("reports enabled true for an enabled school", async () => {
		await enableSchool(schoolA);
		const t = await mkTeacher(schoolA, "1");
		const cfg = await request(app).get("/api/proactive/config").set(auth(t));
		expect(cfg.body.data).toEqual({ enabled: true });
	});

	it("keeps one teacher's cards and inbox from another teacher", async () => {
		await enableSchool(schoolA);
		const a = await mkTeacher(schoolA, "1");
		const b = await mkTeacher(schoolA, "2");
		const card = await mkCard(schoolA, a, { type: "brief", dedupeKey: "brief-a" });
		const note = await models.ProactiveNotification.create({ schoolId: schoolA, teacherId: a._id, type: "cover", dedupeKey: "note-a" });

		const ownHome = await request(app).get(`/api/proactive/home?date=${DATE}`).set(auth(a));
		expect(ownHome.body.data.cards).toHaveLength(1);

		const otherHome = await request(app).get(`/api/proactive/home?date=${DATE}`).set(auth(b));
		expect(otherHome.body.data.cards).toEqual([]);
		expect(otherHome.body.data.unreadCount).toBe(0);

		const otherInbox = await request(app).get("/api/proactive/inbox").set(auth(b));
		expect(otherInbox.body.data).toEqual([]);

		const dismiss = await request(app).post(`/api/proactive/cards/${card._id}/dismiss`).set(auth(b));
		expect(dismiss.status).toBe(404);
		const read = await request(app).post(`/api/proactive/inbox/${note._id}/read`).set(auth(b));
		expect(read.status).toBe(404);

		expect((await models.ProactiveCard.findById(card._id).lean()).dismissed).toBe(false);
		expect((await models.ProactiveNotification.findById(note._id).lean()).readAt).toBeUndefined();
	});

	it("keeps another school's cards and notifications out of reach", async () => {
		await enableSchool(schoolA);
		await enableSchool(schoolB);
		const a = await mkTeacher(schoolA, "1");
		const c = await mkTeacher(schoolB, "2");
		const card = await mkCard(schoolA, a, { type: "brief", dedupeKey: "brief-a" });

		const home = await request(app).get(`/api/proactive/home?date=${DATE}`).set(auth(c));
		expect(home.body.data.cards).toEqual([]);

		const dismiss = await request(app).post(`/api/proactive/cards/${card._id}/dismiss`).set(auth(c));
		expect(dismiss.status).toBe(404);
	});

	it("never serializes skipIds or declinedBy on any teacher route", async () => {
		await enableSchool(schoolA);
		const t = await mkTeacher(schoolA, "1");
		const other = await mkTeacher(schoolA, "2");
		await mkCard(schoolA, t, { type: "brief", dedupeKey: "brief-t" });
		await models.ProactiveNotification.create({ schoolId: schoolA, teacherId: t._id, type: "cover", dedupeKey: "note-t" });
		await models.ProactivePrefs.create({ teacherId: t._id, mutedCardTypes: ["nudge"] });
		await models.CoverAssignment.create({
			schoolId: schoolA,
			absenceId: new mongoose.Types.ObjectId(),
			slotId: "slot-1",
			date: DATE,
			period: 3,
			subject: "Science",
			originalTeacherId: other._id,
			substituteId: t._id,
			status: "proposed",
			active: true,
			skipIds: [other._id],
		});

		const paths = [
			"/api/proactive/config",
			`/api/proactive/home?date=${DATE}`,
			"/api/proactive/inbox",
			"/api/proactive/prefs",
			`/api/proactive/calendar?date=${DATE}`,
		];
		for (const path of paths) {
			const res = await request(app).get(path).set(auth(t));
			expect(res.status).toBe(200);
			expect(res.text).not.toMatch(/skipIds|declinedBy/);
		}
	});

	it("hides muted and dismissed cards from home", async () => {
		await enableSchool(schoolA);
		const t = await mkTeacher(schoolA, "1");
		await mkCard(schoolA, t, { type: "brief", dedupeKey: "brief" });
		await mkCard(schoolA, t, { type: "nudge", dedupeKey: "nudge" });
		await mkCard(schoolA, t, { type: "context", dedupeKey: "context-dismissed", dismissed: true });

		const put = await request(app).put("/api/proactive/prefs").set(auth(t)).send({ mutedCardTypes: ["nudge"] });
		expect(put.status).toBe(200);

		const home = await request(app).get(`/api/proactive/home?date=${DATE}`).set(auth(t));
		expect(home.body.data.cards.map((c) => c.type)).toEqual(["brief"]);
	});

	it("allows keep-original only on context cards", async () => {
		await enableSchool(schoolA);
		const t = await mkTeacher(schoolA, "1");
		const brief = await mkCard(schoolA, t, { type: "brief", dedupeKey: "brief" });
		const context = await mkCard(schoolA, t, { type: "context", dedupeKey: "context" });

		const refused = await request(app).post(`/api/proactive/cards/${brief._id}/keep-original`).set(auth(t));
		expect(refused.status).toBe(400);

		const kept = await request(app).post(`/api/proactive/cards/${context._id}/keep-original`).set(auth(t));
		expect(kept.status).toBe(200);
		expect(kept.body.data.keptOriginal).toBe(true);
	});
});
