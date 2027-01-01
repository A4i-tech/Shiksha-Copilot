const mongoose = require("mongoose");
const { setupTestDB, closeTestDB } = require("../../setup/db.setup");

const schoolId = new mongoose.Types.ObjectId();

// Required after connect: Model.init() runs against the live connection, not a buffered one.
let ProactiveSchoolConfig;
let ProactiveCard;
let ProactiveContextEvent;
let ProactiveNotification;
let CoverAssignment;
let isEnabled;

const withEnv = async (name, value, fn) => {
	const prev = process.env[name];
	process.env[name] = value;
	try {
		await fn();
	} finally {
		if (prev === undefined) delete process.env[name];
		else process.env[name] = prev;
	}
};

describe("proactive models", () => {
	beforeAll(async () => {
		const c = await setupTestDB();
		await mongoose.connect(`mongodb://${c.host}:${c.port}/proactive-models`);

		ProactiveSchoolConfig = require("../../../models/proactive.school.config.model");
		ProactiveCard = require("../../../models/proactive.card.model");
		ProactiveContextEvent = require("../../../models/proactive.context.event.model");
		ProactiveNotification = require("../../../models/proactive.notification.model");
		CoverAssignment = require("../../../models/cover.assignment.model");
		({ isEnabled } = require("../../../proactive/flags"));

		await Promise.all([
			ProactiveSchoolConfig.init(),
			ProactiveCard.init(),
			ProactiveContextEvent.init(),
			ProactiveNotification.init(),
			CoverAssignment.init(),
		]);
	});

	beforeEach(async () => {
		await Promise.all([
			ProactiveSchoolConfig.deleteMany({}),
			ProactiveCard.deleteMany({}),
			ProactiveContextEvent.deleteMany({}),
			ProactiveNotification.deleteMany({}),
			CoverAssignment.deleteMany({}),
		]);
	});

	afterAll(async () => {
		await closeTestDB();
		await mongoose.disconnect();
	});

	it("rejects a duplicate dedupeKey with 11000 on card, context event and notification", async () => {
		const cases = [
			[ProactiveCard, { schoolId, teacherId: new mongoose.Types.ObjectId(), type: "brief", dedupeKey: "dup" }],
			[ProactiveContextEvent, { schoolId, kind: "rain", dedupeKey: "dup" }],
			[ProactiveNotification, { schoolId, teacherId: new mongoose.Types.ObjectId(), type: "cover", dedupeKey: "dup" }],
		];
		for (const [Model, doc] of cases) {
			await Model.create(doc);
			await expect(Model.create(doc)).rejects.toMatchObject({ code: 11000 });
		}
	});

	it("rejects a duplicate absenceId and slotId with 11000", async () => {
		const base = { schoolId, absenceId: new mongoose.Types.ObjectId(), slotId: "slot-1", date: "2026-12-16", period: 3, active: true };
		await CoverAssignment.create(base);
		await expect(CoverAssignment.create(base)).rejects.toMatchObject({ code: 11000 });
	});

	it("rejects a second active cover for one substitute, date and period with 11000", async () => {
		const substituteId = new mongoose.Types.ObjectId();
		const base = {
			schoolId,
			absenceId: new mongoose.Types.ObjectId(),
			slotId: "slot-1",
			date: "2026-12-16",
			period: 3,
			substituteId,
			status: "proposed",
			active: true,
		};
		await CoverAssignment.create(base);
		await expect(
			CoverAssignment.create({ ...base, absenceId: new mongoose.Types.ObjectId(), slotId: "slot-2" })
		).rejects.toMatchObject({ code: 11000 });
	});

	it("allows a second cover for one substitute, date and period when the first is inactive", async () => {
		const substituteId = new mongoose.Types.ObjectId();
		const first = {
			schoolId,
			absenceId: new mongoose.Types.ObjectId(),
			slotId: "slot-1",
			date: "2026-12-16",
			period: 3,
			substituteId,
			status: "accepted",
			active: false,
		};
		await CoverAssignment.create(first);
		await expect(
			CoverAssignment.create({ ...first, absenceId: new mongoose.Types.ObjectId(), slotId: "slot-2", status: "proposed", active: true })
		).resolves.toBeTruthy();
	});

	it("does not return skipIds on a plain find", async () => {
		await CoverAssignment.create({
			schoolId,
			absenceId: new mongoose.Types.ObjectId(),
			slotId: "slot-1",
			date: "2026-12-16",
			period: 3,
			active: true,
			skipIds: [new mongoose.Types.ObjectId()],
		});
		const doc = await CoverAssignment.findOne({ slotId: "slot-1" }).lean();
		expect(doc.skipIds).toBeUndefined();
	});

	describe("isEnabled", () => {
		it("is false when PROACTIVE_ENABLED is not true", async () => {
			await ProactiveSchoolConfig.create({ schoolId, enabled: true });
			await withEnv("PROACTIVE_ENABLED", "false", async () => {
				await expect(isEnabled(schoolId)).resolves.toBe(false);
			});
		});

		it("is false when the school flag is off or missing", async () => {
			await withEnv("PROACTIVE_ENABLED", "true", async () => {
				await expect(isEnabled(schoolId)).resolves.toBe(false);
				await ProactiveSchoolConfig.create({ schoolId, enabled: false });
				await expect(isEnabled(schoolId)).resolves.toBe(false);
			});
		});

		it("is true when env and school flag are both on", async () => {
			await ProactiveSchoolConfig.create({ schoolId, enabled: true });
			await withEnv("PROACTIVE_ENABLED", "true", async () => {
				await expect(isEnabled(schoolId)).resolves.toBe(true);
			});
		});
	});
});
