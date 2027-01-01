const mongoose = require("mongoose");
const { setupTestDB, closeTestDB } = require("../../setup/db.setup");
const User = require("../../../models/user.model");
const repository = require("../../../proactive/repository");
const manager = require("../../../managers/timetable.manager");

const schoolA = new mongoose.Types.ObjectId();
const schoolB = new mongoose.Types.ObjectId();
const rolesA = [{ role: { scopeType: "SCHOOL" }, dep: schoolA }];
const cls = { name: "Maths", sem: 1, board: "StateBoard", medium: "English", class: 8, section: "A", subject: "maths_1" };
const slot = { dayOfWeek: 1, period: 1, fromTime: "09:00", toTime: "09:45", class: 8, section: "A", subject: "Maths" };
const MONDAY = "2026-12-14";

const mkTeacher = (phone, opts = {}) =>
	User.create({
		identity: { name: "T" + phone, phone },
		roles: [{ role: new mongoose.Types.ObjectId(), dep: opts.schoolId ?? schoolA }],
		profiles: { teacher: { classes: [cls], ...(opts.timetable ? { timetable: opts.timetable } : {}) } },
		isDeleted: opts.isDeleted ?? false,
	});

describe("proactive repository", () => {
	beforeAll(async () => {
		const c = await setupTestDB();
		await mongoose.connect(`mongodb://${c.host}:${c.port}/proactive`);
	});
	beforeEach(async () => {
		await User.deleteMany({});
	});
	afterAll(async () => {
		await closeTestDB();
		await mongoose.disconnect();
	});

	it("returns slots for two teachers of one school and skips another school", async () => {
		await mkTeacher("1", { timetable: [slot] });
		await mkTeacher("2", { timetable: [slot] });
		await mkTeacher("3", { schoolId: schoolB, timetable: [slot] });

		const got = await repository.getSlotsForDate(schoolA, MONDAY);

		expect(got).toHaveLength(2);
		expect(new Set(got.map((s) => s.teacherId)).size).toBe(2);
	});

	it("filters by the ISO weekday of the date", async () => {
		await mkTeacher("1", { timetable: [{ ...slot, dayOfWeek: 2 }] });

		expect(await repository.getSlotsForDate(schoolA, MONDAY)).toHaveLength(0);
		expect(await repository.getSlotsForDate(schoolA, "2026-12-15")).toHaveLength(1);
	});

	it("excludes a deleted teacher", async () => {
		await mkTeacher("1", { timetable: [slot], isDeleted: true });

		expect(await repository.getSlotsForDate(schoolA, MONDAY)).toHaveLength(0);
	});

	it("excludes a teacher without a timetable", async () => {
		await mkTeacher("1");

		expect(await repository.getSlotsForDate(schoolA, MONDAY)).toHaveLength(0);
	});

	it("computes sectionId equal to the timetable manager value", async () => {
		const u = await mkTeacher("1");
		const expected = await manager.put({ _id: u._id, roles: rolesA }, [slot]);

		const got = await repository.getSlotsForDate(schoolA, MONDAY);

		expect(got).toHaveLength(1);
		expect(got[0].sectionId).toBe(expected[0].sectionId);
	});

	it("returns the slot fields, id and minutes", async () => {
		const u = await mkTeacher("1", { timetable: [slot] });

		const got = await repository.getSlotsForDate(schoolA, MONDAY);

		expect(got).toHaveLength(1);
		expect(got[0]).toMatchObject({
			teacherId: String(u._id),
			class: 8,
			section: "A",
			subject: "Maths",
			period: 1,
			fromTime: "09:00",
			toTime: "09:45",
			startMinute: 540,
			endMinute: 585,
		});
		expect(got[0].id).toBe(`${u._id}:1:1`);
	});

	it("getTeachers returns id, name, subjects and classes without secrets", async () => {
		const u = await mkTeacher("1", { timetable: [slot] });
		await mkTeacher("2", { schoolId: schoolB });

		const got = await repository.getTeachers(schoolA);

		expect(got).toHaveLength(1);
		expect(got[0]).toEqual({
			id: String(u._id),
			name: "T1",
			subjects: ["Maths"],
			classes: [{ class: 8, section: "A", subject: "maths_1", name: "Maths" }],
		});
		expect(JSON.stringify(got[0])).not.toMatch(/phone|pin|timetable/i);
	});
});
