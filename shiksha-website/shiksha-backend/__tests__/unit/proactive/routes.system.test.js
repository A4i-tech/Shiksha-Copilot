process.env.JWT_SECRET = "test-jwt-secret";
process.env.PROACTIVE_ENABLED = "true";
process.env.PROACTIVE_TOKEN_SECRET = "test-proactive-token-secret";

const express = require("express");
const request = require("supertest");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const { setupTestDB, closeTestDB } = require("../../setup/db.setup");
const { addDays, localParts } = require("../../../helper/school.time.helper");

const isoWeekday = (date) => ((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
const FUTURE = addDays(localParts(new Date()).date, 3);

const schoolA = new mongoose.Types.ObjectId();
const schoolB = new mongoose.Types.ObjectId();
const cls = { name: "Maths", sem: 1, board: "StateBoard", medium: "English", class: 8, section: "A", subject: "maths_1" };
const slotAt = (period) => ({
	dayOfWeek: isoWeekday(FUTURE),
	period,
	fromTime: "09:00",
	toTime: "09:45",
	class: 8,
	section: "A",
	subject: "Maths",
});

const tokenFor = (schoolId) =>
	`Bearer ${jwt.sign({ typ: "proactive-system", schoolId: String(schoolId) }, process.env.PROACTIVE_TOKEN_SECRET, { expiresIn: "15m" })}`;
const tokenA = tokenFor(schoolA);

let app;
let models;
let role;

beforeAll(async () => {
	const c = await setupTestDB();
	await mongoose.connect(`mongodb://${c.host}:${c.port}/proactive_routes_system`);
	models = {
		User: require("../../../models/user.model"),
		Role: require("../../../models/role.model"),
		ProactiveContextEvent: require("../../../models/proactive.context.event.model"),
		ProactiveCard: require("../../../models/proactive.card.model"),
		ProactiveNotification: require("../../../models/proactive.notification.model"),
		ProactivePrefs: require("../../../models/proactive.prefs.model"),
		CoverAssignment: require("../../../models/cover.assignment.model"),
		StaffAbsence: require("../../../models/staff.absence.model"),
		ProactiveSchoolConfig: require("../../../models/proactive.school.config.model"),
	};
	await models.CoverAssignment.init();
	const proactiveSystemRoutes = require("../../../routes/proactive.system.routes");
	const errorMiddleware = require("../../../middlewares/error.middleware");
	app = express();
	app.use(express.json());
	app.use("/api", proactiveSystemRoutes);
	app.use(errorMiddleware);
});

beforeEach(async () => {
	await Promise.all(Object.values(models).map((m) => m.deleteMany({})));
	await models.ProactiveSchoolConfig.create({ schoolId: schoolA, enabled: true });
	role = await models.Role.create({ name: "System Test Teacher", scopeType: "SCHOOL", permissions: ["proactive.use"] });
});

afterAll(async () => {
	await closeTestDB();
	await mongoose.disconnect();
});

const mkTeacher = (school, phone, timetable = []) =>
	models.User.create({
		identity: { name: `Teacher ${phone}`, phone },
		roles: [{ role: role._id, dep: school }],
		profiles: { teacher: { classes: [cls], timetable } },
	});

const cardEffect = (teacher, key = `brief:${teacher._id}:${FUTURE}`) => ({
	kind: "card",
	key,
	data: { type: "brief", teacherId: String(teacher._id), date: FUTURE, title: "Tomorrow", whyText: "Why", ruleId: "evening-brief", payload: { items: [] } },
});

const notificationEffect = (teacher, coverId = `${new mongoose.Types.ObjectId()}:${FUTURE}`) => ({
	kind: "notification",
	key: `no-cover:${coverId}`,
	data: { type: "no-cover", title: "No cover found", body: "Tell the Headmaster", teacher_id: String(teacher._id), cover_id: coverId },
});

const assignEffect = (absence, teacher, slotId, substitute, period = 2) => ({
	kind: "cover.assign",
	key: `cover:${absence._id}:${slotId}`,
	data: {
		absence_id: String(absence._id),
		slot_id: slotId,
		school_id: "ignored",
		date: FUTURE,
		period,
		section: "8A",
		subject: "Maths",
		original_teacher_id: String(teacher._id),
		substitute_id: String(substitute._id),
		status: "proposed",
		skip_ids: [],
	},
});

const post = (token, effects) => request(app).post("/api/proactive/system/effects").set("Authorization", token).send({ effects });

describe("proactive system routes auth", () => {
	it("answers 401 with no token", async () => {
		const res = await request(app).get("/api/proactive/system/state").query({ date: FUTURE });
		expect(res.status).toBe(401);
	});

	it("answers 401 for a user JWT", async () => {
		const user = await mkTeacher(schoolA, "9000000001");
		const res = await request(app)
			.get("/api/proactive/system/state")
			.query({ date: FUTURE })
			.set("Authorization", `Bearer ${user.generateAuthToken()}`);
		expect(res.status).toBe(401);
	});

	it("answers 404 for a school that is not enabled", async () => {
		const res = await request(app).get("/api/proactive/system/state").query({ date: FUTURE }).set("Authorization", tokenFor(schoolB));
		expect(res.status).toBe(404);
	});
});

describe("proactive system state", () => {
	it("returns only the token school and includes skipIds", async () => {
		const tA = await mkTeacher(schoolA, "9000000002", [slotAt(1)]);
		const tB = await mkTeacher(schoolB, "9000000003", [slotAt(1)]);
		const declined = new mongoose.Types.ObjectId();
		const absence = await models.StaffAbsence.create({ schoolId: schoolA, teacherId: tA._id, date: FUTURE, periods: [1] });
		await models.CoverAssignment.create({
			schoolId: schoolA,
			absenceId: absence._id,
			slotId: `${tA._id}:${slotAt(1).dayOfWeek}:1`,
			date: FUTURE,
			period: 1,
			originalTeacherId: tA._id,
			status: "open",
			active: false,
			skipIds: [declined],
		});

		const res = await request(app).get("/api/proactive/system/state").query({ date: FUTURE }).set("Authorization", tokenA);

		expect(res.status).toBe(200);
		const data = res.body.data;
		const ids = data.teachers.map((t) => t.id);
		expect(ids).toEqual([String(tA._id)]);
		expect(ids).not.toContain(String(tB._id));
		expect(data.slots.map((s) => s.teacherId)).toEqual([String(tA._id)]);
		expect(data.covers).toHaveLength(1);
		expect(data.covers[0].skipIds).toEqual([String(declined)]);
	});
});

describe("proactive system effects", () => {
	it("applies a card once and answers duplicate on the second run", async () => {
		const t = await mkTeacher(schoolA, "9000000004");
		const effects = [cardEffect(t)];

		const first = await post(tokenA, effects);
		const second = await post(tokenA, effects);

		expect(first.body.data.results).toEqual([{ key: effects[0].key, status: "applied" }]);
		expect(second.body.data.results).toEqual([{ key: effects[0].key, status: "duplicate" }]);
		expect(await models.ProactiveCard.countDocuments({ dedupeKey: effects[0].key })).toBe(1);
	});

	it("answers conflict for a double booked substitute and keeps the first booking", async () => {
		const sub = await mkTeacher(schoolA, "9000000005");
		const t1 = await mkTeacher(schoolA, "9000000006", [slotAt(2)]);
		const t2 = await mkTeacher(schoolA, "9000000007", [slotAt(2)]);
		const a1 = await models.StaffAbsence.create({ schoolId: schoolA, teacherId: t1._id, date: FUTURE, periods: [2] });
		const a2 = await models.StaffAbsence.create({ schoolId: schoolA, teacherId: t2._id, date: FUTURE, periods: [2] });
		const slot = (t) => `${t._id}:${slotAt(2).dayOfWeek}:2`;

		const res = await post(tokenA, [assignEffect(a1, t1, slot(t1), sub), assignEffect(a2, t2, slot(t2), sub)]);

		expect(res.body.data.results.map((r) => r.status)).toEqual(["applied", "conflict"]);
		const booked = await models.CoverAssignment.find({ substituteId: sub._id, active: true }).lean();
		expect(booked).toHaveLength(1);
		expect(String(booked[0].absenceId)).toBe(String(a1._id));
	});

	it("marks an invalid effect and still applies the others", async () => {
		const t = await mkTeacher(schoolA, "9000000008");
		const effects = [{ kind: "bogus", key: "x", data: {} }, cardEffect(t)];

		const res = await post(tokenA, effects);

		expect(res.body.data.results[0]).toMatchObject({ key: "x", status: "invalid" });
		expect(res.body.data.results[1]).toEqual({ key: effects[1].key, status: "applied" });
	});

	it("marks a notification for a teacher of another school as invalid", async () => {
		const tB = await mkTeacher(schoolB, "9000000009");
		const effect = notificationEffect(tB);

		const res = await post(tokenA, [effect]);

		expect(res.body.data.results[0]).toMatchObject({ key: effect.key, status: "invalid" });
		expect(await models.ProactiveNotification.countDocuments()).toBe(0);
	});

	it("never writes into another school even when the effect names it", async () => {
		const tA = await mkTeacher(schoolA, "9000000010");
		const tB = await mkTeacher(schoolB, "9000000011");
		const ownCard = { ...cardEffect(tA, "brief:own"), data: { ...cardEffect(tA).data, schoolId: String(schoolB) } };
		const foreignCard = cardEffect(tB, "brief:foreign");

		const res = await post(tokenA, [ownCard, foreignCard]);

		expect(res.body.data.results.map((r) => r.status)).toEqual(["applied", "invalid"]);
		const stored = await models.ProactiveCard.findOne({ dedupeKey: "brief:own" }).lean();
		expect(String(stored.schoolId)).toBe(String(schoolA));
		expect(await models.ProactiveCard.countDocuments({ dedupeKey: "brief:foreign" })).toBe(0);
	});

	it("closes a cover as unavailable and answers duplicate when repeated", async () => {
		const t = await mkTeacher(schoolA, "9000000014", [slotAt(4)]);
		const absence = await models.StaffAbsence.create({ schoolId: schoolA, teacherId: t._id, date: FUTURE, periods: [4] });
		const slotId = `${t._id}:${slotAt(4).dayOfWeek}:4`;
		const effect = {
			kind: "cover.unavailable",
			key: `cover:${absence._id}:${slotId}`,
			data: {
				absence_id: String(absence._id),
				slot_id: slotId,
				date: FUTURE,
				period: 4,
				subject: "Maths",
				original_teacher_id: String(t._id),
				substitute_id: null,
				status: "unavailable",
			},
		};

		const first = await post(tokenA, [effect]);
		const second = await post(tokenA, [effect]);

		expect(first.body.data.results[0].status).toBe("applied");
		expect(second.body.data.results[0].status).toBe("duplicate");
		const cover = await models.CoverAssignment.findOne({ absenceId: absence._id }).lean();
		expect(cover).toMatchObject({ status: "unavailable", active: false, substituteId: null });
	});

	it("marks a cover for another school's absence as invalid", async () => {
		const sub = await mkTeacher(schoolA, "9000000012");
		const tB = await mkTeacher(schoolB, "9000000013", [slotAt(3)]);
		const absenceB = await models.StaffAbsence.create({ schoolId: schoolB, teacherId: tB._id, date: FUTURE, periods: [3] });
		const effect = assignEffect(absenceB, tB, `${tB._id}:${slotAt(3).dayOfWeek}:3`, sub, 3);

		const res = await post(tokenA, [effect]);

		expect(res.body.data.results[0]).toMatchObject({ status: "invalid" });
		expect(await models.CoverAssignment.countDocuments()).toBe(0);
	});
});
