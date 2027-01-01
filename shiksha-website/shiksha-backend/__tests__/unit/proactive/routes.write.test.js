process.env.JWT_SECRET = "test-jwt-secret";
process.env.PROACTIVE_ENABLED = "true";

const express = require("express");
const request = require("supertest");
const mongoose = require("mongoose");
const { setupTestDB, closeTestDB } = require("../../setup/db.setup");
const { addDays, localParts } = require("../../../helper/school.time.helper");

const isoWeekday = (date) => ((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
const FUTURE = addDays(localParts(new Date()).date, 3);

const schoolA = new mongoose.Types.ObjectId();
const schoolB = new mongoose.Types.ObjectId();
const cls = { name: "Maths", sem: 1, board: "StateBoard", medium: "English", class: 8, section: "A", subject: "maths_1" };
const slotAt = (period, date = FUTURE) => ({
	dayOfWeek: isoWeekday(date),
	period,
	fromTime: "09:00",
	toTime: "09:45",
	class: 8,
	section: "A",
	subject: "Maths",
});

let app;
let models;
let teacherRole;
let reporterRole;

beforeAll(async () => {
	const c = await setupTestDB();
	await mongoose.connect(`mongodb://${c.host}:${c.port}/proactive_routes_write`);
	// models load after the connection opens, so their unique indexes build
	models = {
		User: require("../../../models/user.model"),
		Role: require("../../../models/role.model"),
		ProactiveSchoolConfig: require("../../../models/proactive.school.config.model"),
		ProactiveContextEvent: require("../../../models/proactive.context.event.model"),
		ProactiveCard: require("../../../models/proactive.card.model"),
		ProactiveNotification: require("../../../models/proactive.notification.model"),
		ProactivePrefs: require("../../../models/proactive.prefs.model"),
		CoverAssignment: require("../../../models/cover.assignment.model"),
		StaffAbsence: require("../../../models/staff.absence.model"),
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
	teacherRole = await models.Role.create({ name: "Write Test Teacher", scopeType: "SCHOOL", permissions: ["proactive.use"] });
	reporterRole = await models.Role.create({
		name: "Write Test Reporter",
		scopeType: "SCHOOL",
		permissions: ["proactive.use", "proactive.context.report"],
	});
});

afterAll(async () => {
	await closeTestDB();
	await mongoose.disconnect();
});

const mkTeacher = (school, phone, { role = teacherRole, timetable = [] } = {}) =>
	models.User.create({
		identity: { name: `Teacher ${phone}`, phone },
		roles: [{ role: role._id, dep: school }],
		profiles: { teacher: { classes: [cls], timetable } },
	});

const auth = (user) => ({ Authorization: `Bearer ${user.generateAuthToken()}` });
const enableSchool = (schoolId) => models.ProactiveSchoolConfig.create({ schoolId, enabled: true });

const mkCover = (school, original, substitute, extra = {}) =>
	models.CoverAssignment.create({
		schoolId: school,
		absenceId: new mongoose.Types.ObjectId(),
		slotId: `slot-${new mongoose.Types.ObjectId()}`,
		date: FUTURE,
		period: 3,
		sectionId: "sec_test",
		subject: "Science",
		originalTeacherId: original._id,
		substituteId: substitute._id,
		status: "proposed",
		active: true,
		skipIds: [],
		...extra,
	});

describe("proactive teacher write routes", () => {
	it("rejects a past date with 400", async () => {
		await enableSchool(schoolA);
		const t = await mkTeacher(schoolA, "1", { timetable: [slotAt(1, FUTURE)] });

		const res = await request(app)
			.post("/api/proactive/absences")
			.set(auth(t))
			.send({ date: "2020-01-01", reasonCode: "not_well" });

		expect(res.status).toBe(400);
		expect(await models.StaffAbsence.countDocuments()).toBe(0);
	});

	it("marks absent for all own periods and creates no cover", async () => {
		await enableSchool(schoolA);
		const t = await mkTeacher(schoolA, "1", { timetable: [slotAt(1), slotAt(3)] });

		const res = await request(app)
			.post("/api/proactive/absences")
			.set(auth(t))
			.send({ date: FUTURE, reasonCode: "not_well" });

		expect(res.status).toBe(200);
		expect(res.body.data.alreadyMarked).toBe(false);
		expect(res.body.data.covers).toEqual([]);
		expect(res.body.data.absence).toEqual({
			id: expect.any(String),
			date: FUTURE,
			periods: [1, 3],
			reasonCode: "not_well",
		});
		expect(await models.CoverAssignment.countDocuments()).toBe(0);
	});

	it("returns the existing absence with alreadyMarked true for a duplicate", async () => {
		await enableSchool(schoolA);
		const t = await mkTeacher(schoolA, "1", { timetable: [slotAt(1), slotAt(3)] });
		const first = await request(app).post("/api/proactive/absences").set(auth(t)).send({ date: FUTURE, reasonCode: "not_well" });

		const again = await request(app).post("/api/proactive/absences").set(auth(t)).send({ date: FUTURE, reasonCode: "personal" });

		expect(again.status).toBe(200);
		expect(again.body.data.alreadyMarked).toBe(true);
		expect(again.body.data.absence.id).toBe(first.body.data.absence.id);
		expect(again.body.data.absence.reasonCode).toBe("not_well");
		expect(await models.StaffAbsence.countDocuments()).toBe(1);
	});

	it("keeps only the requested periods the teacher teaches, and refuses a period not taught", async () => {
		await enableSchool(schoolA);
		const t = await mkTeacher(schoolA, "1", { timetable: [slotAt(1), slotAt(3)] });

		const some = await request(app).post("/api/proactive/absences").set(auth(t)).send({ date: FUTURE, periods: [3], reasonCode: "other" });
		expect(some.body.data.absence.periods).toEqual([3]);

		const other = await mkTeacher(schoolA, "2", { timetable: [slotAt(1)] });
		const none = await request(app).post("/api/proactive/absences").set(auth(other)).send({ date: FUTURE, periods: [5], reasonCode: "other" });
		expect(none.status).toBe(400);
	});

	it("hides one teacher's absence and cover from another teacher", async () => {
		await enableSchool(schoolA);
		const a = await mkTeacher(schoolA, "1", { timetable: [slotAt(3)] });
		const b = await mkTeacher(schoolA, "2");
		const c = await mkTeacher(schoolA, "3");
		await request(app).post("/api/proactive/absences").set(auth(a)).send({ date: FUTURE, reasonCode: "personal" });
		const cover = await mkCover(schoolA, a, b);

		const mine = await request(app).get(`/api/proactive/absences/mine?from=${FUTURE}&to=${FUTURE}`).set(auth(c));
		expect(mine.status).toBe(200);
		expect(mine.body.data).toEqual([]);

		const read = await request(app).get(`/api/proactive/covers/${cover._id}`).set(auth(c));
		expect(read.status).toBe(404);
	});

	it("lets the original teacher read the cover and shows the reason only to the owner", async () => {
		await enableSchool(schoolA);
		const a = await mkTeacher(schoolA, "1", { timetable: [slotAt(3)] });
		const b = await mkTeacher(schoolA, "2");
		const marked = await request(app).post("/api/proactive/absences").set(auth(a)).send({ date: FUTURE, reasonCode: "personal" });
		const cover = await mkCover(schoolA, a, b, {
			absenceId: marked.body.data.absence.id,
			slotId: `${a._id}:${isoWeekday(FUTURE)}:3`,
		});

		const asOriginal = await request(app).get(`/api/proactive/covers/${cover._id}`).set(auth(a));
		expect(asOriginal.status).toBe(200);
		expect(asOriginal.body.data.substituteName).toBeNull();

		const mine = await request(app).get(`/api/proactive/absences/mine?from=${FUTURE}&to=${FUTURE}`).set(auth(a));
		expect(mine.body.data[0].reasonCode).toBe("personal");
		expect(mine.body.data[0].periods[0]).toMatchObject({ period: 3, status: "proposed", substituteName: null });
	});

	it("lets two simultaneous accepts give one success and one cover_not_open", async () => {
		await enableSchool(schoolA);
		const a = await mkTeacher(schoolA, "1");
		const b = await mkTeacher(schoolA, "2");
		const cover = await mkCover(schoolA, a, b);

		const [x, y] = await Promise.all([
			request(app).post(`/api/proactive/covers/${cover._id}/respond`).set(auth(b)).send({ accept: true }),
			request(app).post(`/api/proactive/covers/${cover._id}/respond`).set(auth(b)).send({ accept: true }),
		]);

		expect([x.status, y.status].sort()).toEqual([200, 409]);
		const loser = x.status === 409 ? x : y;
		expect(loser.body.code).toBe("cover_not_open");
		const stored = await models.CoverAssignment.findById(cover._id).lean();
		expect(stored.status).toBe("accepted");
		expect(stored.version).toBe(1);
	});

	it("answers 404 when a teacher who was not asked responds", async () => {
		await enableSchool(schoolA);
		const a = await mkTeacher(schoolA, "1");
		const b = await mkTeacher(schoolA, "2");
		const c = await mkTeacher(schoolA, "3");
		const cover = await mkCover(schoolA, a, b);

		const res = await request(app).post(`/api/proactive/covers/${cover._id}/respond`).set(auth(c)).send({ accept: true });

		expect(res.status).toBe(404);
		expect((await models.CoverAssignment.findById(cover._id).lean()).status).toBe("proposed");
	});

	it("sets status open and active false on decline, and stores no declinedBy", async () => {
		await enableSchool(schoolA);
		const a = await mkTeacher(schoolA, "1");
		const b = await mkTeacher(schoolA, "2");
		const cover = await mkCover(schoolA, a, b);

		const res = await request(app).post(`/api/proactive/covers/${cover._id}/respond`).set(auth(b)).send({ accept: false });

		expect(res.status).toBe(200);
		expect(res.text).not.toMatch(/skipIds|declinedBy/);
		const raw = await models.CoverAssignment.collection.findOne({ _id: cover._id });
		expect(raw.status).toBe("open");
		expect(raw.active).toBe(false);
		expect(raw.substituteId).toBeNull();
		expect(raw.skipIds).toEqual([b._id]);
		expect(raw).not.toHaveProperty("declinedBy");
		expect(raw.version).toBe(1);
	});

	it("refuses a context event whose body holds studentName", async () => {
		await enableSchool(schoolA);
		const t = await mkTeacher(schoolA, "1", { role: reporterRole, timetable: [slotAt(1)] });

		const res = await request(app)
			.post("/api/proactive/context-events")
			.set(auth(t))
			.send({ kind: "rain", date: FUTURE, sectionId: "a".repeat(24), studentName: "Asha" });

		expect(res.status).toBe(400);
	});

	it("refuses a context event for a class the teacher does not teach", async () => {
		await enableSchool(schoolA);
		const teaches = await mkTeacher(schoolA, "1", { role: reporterRole, timetable: [slotAt(1)] });
		const other = await mkTeacher(schoolA, "2", { role: reporterRole, timetable: [slotAt(2)] });
		const slotOfFirst = `${teaches._id}:${isoWeekday(FUTURE)}:1`;

		const res = await request(app)
			.post("/api/proactive/context-events")
			.set(auth(other))
			.send({ kind: "rain", date: FUTURE, slotId: slotOfFirst });

		expect(res.status).toBe(403);
		expect(await models.ProactiveContextEvent.countDocuments()).toBe(0);
	});

	it("needs proactive.context.report to report a context event", async () => {
		await enableSchool(schoolA);
		const t = await mkTeacher(schoolA, "1", { timetable: [slotAt(1)] });

		const res = await request(app)
			.post("/api/proactive/context-events")
			.set(auth(t))
			.send({ kind: "rain", date: FUTURE, slotId: `${t._id}:${isoWeekday(FUTURE)}:1` });

		expect(res.status).toBe(403);
	});

	it("stores one context event for a repeated report", async () => {
		await enableSchool(schoolA);
		const t = await mkTeacher(schoolA, "1", { role: reporterRole, timetable: [slotAt(1)] });
		const body = { kind: "low-attendance", date: FUTURE, slotId: `${t._id}:${isoWeekday(FUTURE)}:1`, expectedCount: 21 };

		const first = await request(app).post("/api/proactive/context-events").set(auth(t)).send(body);
		const second = await request(app).post("/api/proactive/context-events").set(auth(t)).send(body);

		expect(first.status).toBe(200);
		expect(second.body.data.id).toBe(first.body.data.id);
		expect(await models.ProactiveContextEvent.countDocuments()).toBe(1);
	});

	it("answers config 200 enabled false for an account linked to two schools", async () => {
		await enableSchool(schoolA);
		await enableSchool(schoolB);
		const unlinked = await models.User.create({
			identity: { name: "Two Schools", phone: "9" },
			roles: [
				{ role: teacherRole._id, dep: schoolA },
				{ role: teacherRole._id, dep: schoolB },
			],
			profiles: { teacher: { classes: [] } },
		});

		const res = await request(app).get("/api/proactive/config").set(auth(unlinked));

		expect(res.status).toBe(200);
		expect(res.body.data).toEqual({ enabled: false });
	});
});
