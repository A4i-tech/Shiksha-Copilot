const repository = require("../proactive/repository");
const ProactiveCard = require("../models/proactive.card.model");
const ProactiveNotification = require("../models/proactive.notification.model");
const ProactivePrefs = require("../models/proactive.prefs.model");
const CoverAssignment = require("../models/cover.assignment.model");
const StaffAbsence = require("../models/staff.absence.model");
const ProactiveContextEvent = require("../models/proactive.context.event.model");
const { addDays } = require("../helper/school.time.helper");
const { effectHead, effectDataSchemas } = require("../validations/proactive.system.validation");

const APPLIED = "applied";
const DUPLICATE = "duplicate";
const CONFLICT = "conflict";
const INVALID = "invalid";

const DAY_MS = 864e5;

const isDuplicateKey = (err) => err.code === 11000;

const invalidReason = (effect) => {
	const head = effectHead.validate(effect);
	if (head.error) return head.error.message;
	const body = effectDataSchemas[effect.kind].validate(effect.data);
	return body.error ? body.error.message : null;
};

const insertOnce = async (model, doc) => {
	try {
		await model.create(doc);
		return APPLIED;
	} catch (err) {
		if (isDuplicateKey(err)) return DUPLICATE;
		throw err;
	}
};

const applyCard = (schoolId, teacherIds, effect) => {
	const d = effect.data;
	if (!teacherIds.has(d.teacherId)) return INVALID;
	return insertOnce(ProactiveCard, {
		schoolId,
		teacherId: d.teacherId,
		type: d.type,
		date: d.date,
		slotId: d.slotId,
		title: d.title,
		whyText: d.whyText,
		ruleId: d.ruleId,
		payload: d.payload,
		dedupeKey: effect.key,
		expireAt: new Date(`${addDays(d.date, 2)}T00:00:00Z`),
	});
};

const applyNotification = async (schoolId, teacherIds, effect) => {
	const d = effect.data;
	if (!teacherIds.has(d.teacher_id)) return INVALID;
	const [absenceId, ...slot] = d.cover_id.split(":");
	const cover = await CoverAssignment.findOne({ schoolId, absenceId, slotId: slot.join(":") }).select("_id").lean();
	return insertOnce(ProactiveNotification, {
		schoolId,
		teacherId: d.teacher_id,
		type: d.type,
		title: d.title,
		body: d.body,
		coverId: cover?._id,
		dedupeKey: effect.key,
		expireAt: new Date(Date.now() + 30 * DAY_MS),
	});
};

// Covers are unique per (absenceId, slotId). A write checks the version it read.
const coverWriteError = (err) => {
	if (!isDuplicateKey(err)) throw err;
	return err.keyPattern?.substituteId ? CONFLICT : DUPLICATE;
};

const applyCover = async (schoolId, teacherIds, effect) => {
	const d = effect.data;
	const absence = await StaffAbsence.findOne({ _id: d.absence_id, schoolId }).select("_id").lean();
	if (!absence || !teacherIds.has(d.original_teacher_id)) return INVALID;
	if (d.substitute_id && !teacherIds.has(d.substitute_id)) return INVALID;

	const isAssign = effect.kind === "cover.assign";
	const fields = {
		date: d.date,
		period: d.period,
		subject: d.subject,
		originalTeacherId: d.original_teacher_id,
		substituteId: isAssign ? d.substitute_id : null,
		status: isAssign ? "proposed" : "unavailable",
		active: isAssign,
	};
	if (isAssign) fields.skipIds = d.skip_ids;

	const existing = await CoverAssignment.findOne({ schoolId, absenceId: d.absence_id, slotId: d.slot_id }).lean();
	if (!existing) {
		try {
			await CoverAssignment.create({ ...fields, schoolId, absenceId: d.absence_id, slotId: d.slot_id, version: 0 });
			return APPLIED;
		} catch (err) {
			return coverWriteError(err);
		}
	}

	if (existing.status === "accepted") return CONFLICT;
	if (existing.status === fields.status && existing.substituteId?.toString() === fields.substituteId?.toString()) {
		return DUPLICATE;
	}

	try {
		const done = await CoverAssignment.findOneAndUpdate(
			{ _id: existing._id, version: existing.version, status: { $ne: "accepted" } },
			{ $set: fields, $inc: { version: 1 } }
		);
		return done ? APPLIED : CONFLICT;
	} catch (err) {
		return coverWriteError(err);
	}
};

const APPLY = {
	card: applyCard,
	notification: applyNotification,
	"cover.assign": applyCover,
	"cover.unavailable": applyCover,
};

exports.state = async (schoolId, date) => {
	const [slots, teachers, absences, covers, contextEvents, cards] = await Promise.all([
		repository.getSlotsForDate(schoolId, date),
		repository.getTeachers(schoolId),
		StaffAbsence.find({ schoolId, date }).lean(),
		CoverAssignment.find({ schoolId, date }).select("+skipIds").lean(),
		ProactiveContextEvent.find({ schoolId, date }).lean(),
		ProactiveCard.find({ schoolId, date }).select("dedupeKey").lean(),
	]);
	const [notifications, prefs] = await Promise.all([
		ProactiveNotification.find({ schoolId, coverId: { $in: covers.map((c) => c._id) } }).select("dedupeKey").lean(),
		ProactivePrefs.find({ teacherId: { $in: teachers.map((t) => t.id) } }).lean(),
	]);
	return {
		date,
		slots,
		teachers,
		absences,
		covers,
		contextEvents,
		prefs: prefs.map((p) => ({ teacherId: String(p.teacherId), mutedCardTypes: p.mutedCardTypes })),
		cardKeys: cards.map((c) => c.dedupeKey),
		notificationKeys: notifications.map((n) => n.dedupeKey),
	};
};

exports.applyEffects = async (schoolId, effects) => {
	const teacherIds = new Set((await repository.getTeachers(schoolId)).map((t) => t.id));
	const results = [];
	for (const effect of effects) {
		const reason = invalidReason(effect);
		if (reason) {
			results.push({ key: effect?.key ?? null, status: INVALID, message: reason });
			continue;
		}
		results.push({ key: effect.key, status: await APPLY[effect.kind](schoolId, teacherIds, effect) });
	}
	return { results };
};
