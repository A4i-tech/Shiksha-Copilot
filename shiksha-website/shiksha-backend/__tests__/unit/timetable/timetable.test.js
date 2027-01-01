const mongoose = require("mongoose");
const { setupTestDB, closeTestDB, resetTestDB } = require("../../setup/db.setup");
const User = require("../../../models/user.model");
const { validateTimetable } = require("../../../validations/timetable.validation");
const manager = require("../../../managers/timetable.manager");

const school = new mongoose.Types.ObjectId();
const roles = [{ role: { scopeType: "SCHOOL" }, dep: school }];
const cls = { name: "Maths", sem: 1, board: "StateBoard", medium: "English", class: 8, section: "A", subject: "maths_1" };
const cls2 = { ...cls, name: "English 2", subject: "english 2_1" };
const slot = { dayOfWeek: 1, period: 1, fromTime: "09:00", toTime: "09:45", class: 8, section: "A", subject: "Maths" };

const mkTeacher = (phone) =>
	User.create({
		identity: { name: "T", phone },
		roles: [{ role: new mongoose.Types.ObjectId(), dep: school }],
		profiles: { teacher: { classes: [cls, cls2] } },
	}).then((u) => ({ _id: u._id, roles }));

const validate = (timetable) =>
	new Promise((resolve) => {
		const res = { status: (code) => ({ json: (body) => resolve({ code, body }) }) };
		validateTimetable({ body: timetable }, res, () => resolve({ code: 200 }));
	});

describe("teacher timetable", () => {
	beforeAll(async () => {
		const c = await setupTestDB();
		await mongoose.connect(`mongodb://${c.host}:${c.port}/timetable`);
	});
	beforeEach(resetTestDB);
	afterAll(async () => {
		await closeTestDB();
		await mongoose.disconnect();
	});

	it("saves and returns slots with sectionId", async () => {
		const a = await mkTeacher("1");
		await manager.put(a, [slot]);
		const got = await manager.get(a);
		expect(got).toHaveLength(1);
		expect(got[0]).toMatchObject(slot);
		expect(got[0].sectionId).toMatch(/^sec_[0-9a-f]{16}$/);
	});

	it("accepts a slot whose subject equals the class item name", async () => {
		const a = await mkTeacher("1");
		const s = { ...slot, subject: "English 2" };
		await manager.put(a, [s]);
		expect((await manager.get(a))[0]).toMatchObject(s);
	});

	it("leaves out a slot whose class was removed", async () => {
		const a = await mkTeacher("1");
		await manager.put(a, [slot]);
		await User.updateOne({ _id: a._id }, { "profiles.teacher.classes": [cls2] });
		expect(await manager.get(a)).toEqual([]);
	});

	it("rejects a save from an account without a teacher profile", async () => {
		const u = await User.create({ identity: { name: "A", phone: "9" }, roles: [{ role: new mongoose.Types.ObjectId(), dep: school }], profiles: {} });
		await expect(manager.put({ _id: u._id, roles }, [slot])).rejects.toMatchObject({ statusCode: 403 });
	});

	it("rejects overlap on the same day", async () => {
		const r = await validate([slot, { ...slot, period: 2, fromTime: "09:30", toTime: "10:15" }]);
		expect(r.code).toBe(400);
		expect(r.body.error[0]).toMatch(/overlap/);
	});

	it("rejects unknown class with readable message", async () => {
		const a = await mkTeacher("1");
		await expect(manager.put(a, [slot, { ...slot, class: 9, section: "B" }])).rejects.toMatchObject({
			statusCode: 400,
			message: "Slot 2: class 9 section B subject Maths is not in your classes. Add it in your class setup or fix the slot.",
		});
	});

	it("never returns another teacher timetable", async () => {
		const a = await mkTeacher("1");
		const b = await mkTeacher("2");
		await manager.put(b, [slot]);
		expect(await manager.get(a)).toEqual([]);
	});

	it("returns an empty list for a user without a teacher profile", async () => {
		const u = await User.create({
			identity: { name: "NoTeacher", phone: "3" },
			roles: [{ role: new mongoose.Types.ObjectId(), dep: school }],
			profiles: {},
		});
		expect(await manager.get({ _id: u._id, roles })).toEqual([]);
	});

	it("accepts an empty list", async () => {
		const a = await mkTeacher("1");
		await manager.put(a, [slot]);
		expect((await validate([])).code).toBe(200);
		await manager.put(a, []);
		expect(await manager.get(a)).toEqual([]);
	});
});
