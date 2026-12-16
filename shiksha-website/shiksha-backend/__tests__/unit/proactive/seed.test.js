const path = require("path");
const { spawnSync } = require("child_process");
const mongoose = require("mongoose");
const { setupTestDB, closeTestDB } = require("../../setup/db.setup");
const User = require("../../../models/user.model");
const School = require("../../../models/school.model");
const ClassModel = require("../../../models/school.class.model");
const ProactiveSchoolConfig = require("../../../models/proactive.school.config.model");
const { seedDemo } = require("../../../scripts/proactive-seed-demo");

const SEED_SCRIPT = path.join(__dirname, "../../../scripts/proactive-seed-demo.js");
const seedArgs = { meenaBusy: false, pin: "1234", pinSecret: "test-secret" };

const snapshot = async () => {
	const users = await User.find({}).lean();
	const teachers = users
		.map((u) => JSON.parse(JSON.stringify({ phone: u.identity.phone, roles: u.roles, classes: u.profiles.teacher.classes, timetable: u.profiles.teacher.timetable }, (k, v) => (k === "_id" ? undefined : v))))
		.sort((a, b) => a.phone.localeCompare(b.phone));
	const classDocs = await ClassModel.find({}).lean();
	return {
		teachers,
		schools: await School.countDocuments({}),
		classDetails: classDocs.map((c) => c.classDetails.map((d) => `${d.standard}${d.section}`).sort()),
		configs: await ProactiveSchoolConfig.countDocuments({}),
	};
};

describe("proactive demo seed", () => {
	let uri;
	beforeAll(async () => {
		const c = await setupTestDB();
		uri = `mongodb://${c.host}:${c.port}/proactive`;
		await mongoose.connect(uri);
	});
	beforeEach(async () => {
		await Promise.all([User, School, ClassModel, ProactiveSchoolConfig].map((m) => m.deleteMany({})));
	});
	afterAll(async () => {
		await closeTestDB();
		await mongoose.disconnect();
	});

	it("creates the three teachers, the sections and the school flag", async () => {
		await seedDemo(seedArgs);

		const names = (await User.find({}).lean()).map((u) => u.identity.name).sort();
		expect(names).toEqual(["Lakshmi", "Meena", "Ravi"]);
		const school = await School.findOne({ schoolId: 990001 }).lean();
		const classDoc = await ClassModel.findOne({ schoolId: school._id }).lean();
		expect(classDoc.classDetails.map((d) => `${d.standard}${d.section}`).sort()).toEqual(["6C", "7A", "8A", "8B"]);
		expect((await ProactiveSchoolConfig.findOne({ schoolId: school._id }).lean()).enabled).toBe(true);
	});

	it("has no two slots for one teacher in the same period of one day", async () => {
		await seedDemo({ ...seedArgs, meenaBusy: true });

		for (const u of await User.find({}).lean()) {
			const keys = u.profiles.teacher.timetable.map((s) => `${s.dayOfWeek}:${s.period}`);
			expect(new Set(keys).size).toBe(keys.length);
		}
	});

	it("names only real sections and classes for every slot", async () => {
		await seedDemo({ ...seedArgs, meenaBusy: true });
		const school = await School.findOne({ schoolId: 990001 }).lean();
		const classDoc = await ClassModel.findOne({ schoolId: school._id }).lean();
		const sections = classDoc.classDetails.map((d) => `${d.standard}${d.section}`);

		for (const u of await User.find({}).lean()) {
			const { classes, timetable } = u.profiles.teacher;
			for (const s of timetable) {
				expect(sections).toContain(`${s.class}${s.section}`);
				expect(classes.some((c) => c.class === s.class && c.section === s.section && c.name === s.subject)).toBe(true);
			}
		}
	});

	it("changes nothing when run twice", async () => {
		await seedDemo(seedArgs);
		const first = await snapshot();

		await seedDemo(seedArgs);

		expect(await snapshot()).toEqual(first);
	});

	it("adds the Meena period 3 slot only with meenaBusy", async () => {
		await seedDemo(seedArgs);
		const meena = await User.findOne({ "identity.name": "Meena" }).lean();
		expect(meena.profiles.teacher.timetable.some((s) => s.dayOfWeek === 4 && s.period === 3)).toBe(false);

		await seedDemo({ ...seedArgs, meenaBusy: true });
		const busy = await User.findOne({ "identity.name": "Meena" }).lean();
		expect(busy.profiles.teacher.timetable.some((s) => s.dayOfWeek === 4 && s.period === 3)).toBe(true);
	});

	it("refuses to run in NODE_ENV=production", () => {
		const result = spawnSync(process.execPath, [SEED_SCRIPT], {
			env: { NODE_ENV: "production", MONGO_URL: uri, DEMO_TEACHER_PIN: "1234", PIN_SECRET_KEY: "test-secret" },
			encoding: "utf8",
		});

		expect(result.status).toBe(1);
		expect(result.stderr).toMatch(/Refusing to seed NODE_ENV=production/);
	});
});
