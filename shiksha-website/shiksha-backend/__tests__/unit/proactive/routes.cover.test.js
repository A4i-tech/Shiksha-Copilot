process.env.JWT_SECRET = "test-jwt-secret";
process.env.PROACTIVE_ENABLED = "true";

const express = require("express");
const request = require("supertest");
const mongoose = require("mongoose");
const { setupTestDB, closeTestDB } = require("../../setup/db.setup");
const { addDays, localParts } = require("../../../helper/school.time.helper");
const { sectionId } = require("../../../helper/section.helper");

const isoWeekday = (date) => ((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
const FUTURE = addDays(localParts(new Date()).date, 3);

const schoolA = new mongoose.Types.ObjectId();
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

beforeAll(async () => {
	const c = await setupTestDB();
	await mongoose.connect(`mongodb://${c.host}:${c.port}/proactive_routes_cover`);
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
	teacherRole = await models.Role.create({ name: "Cover Test Teacher", scopeType: "SCHOOL", permissions: ["proactive.use"] });
	await models.ProactiveSchoolConfig.create({ schoolId: schoolA, enabled: true });
});

afterAll(async () => {
	await closeTestDB();
	await mongoose.disconnect();
});

const mkTeacher = (phone, { timetable = [] } = {}) =>
	models.User.create({
		identity: { name: `Teacher ${phone}`, phone },
		roles: [{ role: teacherRole._id, dep: schoolA }],
		profiles: { teacher: { classes: [cls], timetable } },
	});

const auth = (user) => ({ Authorization: `Bearer ${user.generateAuthToken()}` });

// The cover slot id matches the timetable slot id: teacherId:dayOfWeek:period.
const mkCover = (original, substitute, period = 3) =>
	models.CoverAssignment.create({
		schoolId: schoolA,
		absenceId: new mongoose.Types.ObjectId(),
		slotId: `${original._id}:${isoWeekday(FUTURE)}:${period}`,
		date: FUTURE,
		period,
		sectionId: "sec_test",
		subject: "Maths",
		originalTeacherId: original._id,
		substituteId: substitute._id,
		status: "proposed",
		active: true,
		skipIds: [],
	});

describe("proactive cover read route", () => {
	it("gives the substitute the slot minutes and the original teacher id", async () => {
		const original = await mkTeacher("1", { timetable: [slotAt(3)] });
		const substitute = await mkTeacher("2");
		const cover = await mkCover(original, substitute);

		const res = await request(app).get(`/api/proactive/covers/${cover._id}`).set(auth(substitute));

		expect(res.status).toBe(200);
		expect(res.body.data).toMatchObject({
			startMinute: 540,
			endMinute: 585,
			originalTeacherId: String(original._id),
			sectionId: sectionId(String(schoolA), cls.board, cls.medium, 8, "A", "Maths"),
			sectionLabel: "8A",
		});
	});

	it("gives the original teacher the same fields", async () => {
		const original = await mkTeacher("1", { timetable: [slotAt(3)] });
		const substitute = await mkTeacher("2");
		const cover = await mkCover(original, substitute);

		const res = await request(app).get(`/api/proactive/covers/${cover._id}`).set(auth(original));

		expect(res.status).toBe(200);
		expect(res.body.data).toMatchObject({ startMinute: 540, endMinute: 585, originalTeacherId: String(original._id) });
	});

	it("answers 404 for a teacher who is neither substitute nor original", async () => {
		const original = await mkTeacher("1", { timetable: [slotAt(3)] });
		const substitute = await mkTeacher("2");
		const stranger = await mkTeacher("3");
		const cover = await mkCover(original, substitute);

		const res = await request(app).get(`/api/proactive/covers/${cover._id}`).set(auth(stranger));

		expect(res.status).toBe(404);
	});

	it("answers 404 when the cover slot no longer exists in the timetable", async () => {
		const original = await mkTeacher("1");
		const substitute = await mkTeacher("2");
		const cover = await mkCover(original, substitute);

		const res = await request(app).get(`/api/proactive/covers/${cover._id}`).set(auth(substitute));

		expect(res.status).toBe(404);
		expect(res.body.message).toBe("Cover not found.");
	});
});
