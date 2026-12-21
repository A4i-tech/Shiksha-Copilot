const AppError = require("../helper/app.error");
const { schoolDependency } = require("../helper/permission.helper");
const flags = require("../proactive/flags");
const repository = require("../proactive/repository");
const ProactiveCard = require("../models/proactive.card.model");
const ProactiveNotification = require("../models/proactive.notification.model");
const ProactivePrefs = require("../models/proactive.prefs.model");
const CoverAssignment = require("../models/cover.assignment.model");
const StaffAbsence = require("../models/staff.absence.model");
const ProactiveContextEvent = require("../models/proactive.context.event.model");
const User = require("../models/user.model");
const { localParts, addDays } = require("../helper/school.time.helper");

const notFound = (message) => new AppError(message, 404);

const cardView = (c) => ({
	id: String(c._id),
	type: c.type,
	title: c.title,
	why: c.whyText,
	ruleId: c.ruleId,
	payload: c.payload,
	dismissed: c.dismissed,
	keptOriginal: c.keptOriginal,
});

const notificationView = (n) => ({
	id: String(n._id),
	type: n.type,
	title: n.title,
	body: n.body,
	why: n.whyText,
	coverId: n.coverId ? String(n.coverId) : null,
	readAt: n.readAt ?? null,
	createdAt: n.createdAt,
});

const ownCard = (user, schoolId, id) => ({ _id: id, schoolId, teacherId: user._id });

exports.cardView = cardView;
exports.notificationView = notificationView;

exports.config = async (user) => {
	if (process.env.PROACTIVE_ENABLED !== "true") return { enabled: false };
	let schoolId;
	try {
		schoolId = schoolDependency(user.roles);
	} catch (err) {
		if (err.statusCode !== 409) throw err;
		return { enabled: false };
	}
	return { enabled: await flags.isEnabled(schoolId) };
};

exports.home = async (user, schoolId, date) => {
	const prefs = await ProactivePrefs.findOne({ teacherId: user._id }).lean();
	const [cards, unreadCount] = await Promise.all([
		ProactiveCard.find({
			schoolId,
			teacherId: user._id,
			date,
			dismissed: false,
			type: { $nin: prefs?.mutedCardTypes ?? [] },
		}).sort({ createdAt: 1 }).lean(),
		ProactiveNotification.countDocuments({ schoolId, teacherId: user._id, readAt: null }),
	]);
	return { unreadCount, cards: cards.map(cardView) };
};

exports.dismissCard = async (user, schoolId, id) => {
	const card = await ProactiveCard.findOneAndUpdate(ownCard(user, schoolId, id), { dismissed: true }, { new: true }).lean();
	if (!card) throw notFound("Card not found.");
	return cardView(card);
};

exports.keepOriginal = async (user, schoolId, id) => {
	const card = await ProactiveCard.findOne(ownCard(user, schoolId, id)).lean();
	if (!card) throw notFound("Card not found.");
	if (card.type !== "context") throw new AppError("Only context cards can keep the original.", 400);
	await ProactiveCard.updateOne({ _id: id }, { keptOriginal: true });
	return cardView({ ...card, keptOriginal: true });
};

exports.getPrefs = async (user) => {
	const prefs = await ProactivePrefs.findOne({ teacherId: user._id }).lean();
	return { mutedCardTypes: prefs?.mutedCardTypes ?? [] };
};

exports.putPrefs = async (user, body) => {
	const prefs = await ProactivePrefs.findOneAndUpdate(
		{ teacherId: user._id },
		{ mutedCardTypes: body.mutedCardTypes },
		{ upsert: true, new: true }
	).lean();
	return { mutedCardTypes: prefs.mutedCardTypes };
};

exports.inbox = async (user, schoolId) => {
	const items = await ProactiveNotification.find({ schoolId, teacherId: user._id })
		.sort({ createdAt: -1 })
		.limit(50)
		.lean();
	return items.map(notificationView);
};

exports.markRead = async (user, schoolId, id) => {
	const filter = { _id: id, schoolId, teacherId: user._id };
	const fresh = await ProactiveNotification.findOneAndUpdate({ ...filter, readAt: null }, { readAt: new Date() }, { new: true }).lean();
	const note = fresh ?? (await ProactiveNotification.findOne(filter).lean());
	if (!note) throw notFound("Notification not found.");
	return notificationView(note);
};

exports.calendar = async (user, schoolId, date) => {
	const me = String(user._id);
	const [slots, covers, absence] = await Promise.all([
		repository.getSlotsForDate(schoolId, date),
		CoverAssignment.find({ schoolId, date, $or: [{ substituteId: user._id }, { originalTeacherId: user._id }] }).lean(),
		StaffAbsence.findOne({ schoolId, teacherId: user._id, date }).lean(),
	]);

	const own = slots.filter((s) => s.teacherId === me);
	const coverItems = covers.map((c) => ({
		coverId: String(c._id),
		period: c.period,
		subject: c.subject,
		sectionId: c.sectionId,
		status: c.status,
		role: String(c.substituteId) === me ? "substitute" : "original",
	}));
	const taken = new Set([
		...own.map((s) => s.period),
		...coverItems.filter((c) => c.role === "substitute").map((c) => c.period),
	]);
	const freePeriods = [...new Set(slots.map((s) => s.period))].filter((p) => !taken.has(p)).sort((a, b) => a - b);

	return {
		date,
		own: own.map(({ period, fromTime, toTime, class: cls, section, subject, sectionId }) => ({
			period, fromTime, toTime, class: cls, section, subject, sectionId,
		})),
		covers: coverItems,
		absence: absence ? { id: String(absence._id), periods: absence.periods, reasonCode: absence.reasonCode } : null,
		freePeriods,
	};
};

const absenceView = (a) => ({
	id: String(a._id),
	date: a.date,
	periods: a.periods,
	reasonCode: a.reasonCode,
});

const nameMap = async (ids) => {
	const users = await User.find({ _id: { $in: ids.filter(Boolean) } }).select("identity.name").lean();
	return new Map(users.map((u) => [String(u._id), u.identity.name]));
};

const coverView = (c, names) => ({
	id: String(c._id),
	date: c.date,
	period: c.period,
	sectionId: c.sectionId,
	subject: c.subject,
	status: c.status,
	originalTeacherName: names.get(String(c.originalTeacherId)),
	substituteName: c.status === "accepted" ? names.get(String(c.substituteId)) : null,
});

const coverNames = (covers) => nameMap(covers.flatMap((c) => [c.originalTeacherId, c.substituteId]));

exports.markAbsent = async (user, schoolId, body) => {
	const now = localParts(new Date());
	if (body.date < now.date) throw new AppError("Cannot mark a past date as absent.", 400);

	const existing = await StaffAbsence.findOne({ teacherId: user._id, date: body.date }).lean();
	if (existing) return { absence: absenceView(existing), alreadyMarked: true, covers: [] };

	const [hour, minute] = now.time.split(":").map(Number);
	const nowMinute = hour * 60 + minute;
	const mine = (await repository.getSlotsForDate(schoolId, body.date)).filter((s) => s.teacherId === String(user._id));
	const periods = [
		...new Set(
			mine
				.filter((s) => !body.periods || body.periods.includes(s.period))
				.filter((s) => !(body.date === now.date && s.endMinute <= nowMinute))
				.map((s) => s.period)
		),
	].sort((a, b) => a - b);
	if (!periods.length) throw new AppError("No periods are left to mark absent on that date.", 400);

	try {
		const created = await StaffAbsence.create({
			schoolId,
			teacherId: user._id,
			markedBy: user._id,
			date: body.date,
			periods,
			reasonCode: body.reasonCode,
		});
		return { absence: absenceView(created), alreadyMarked: false, covers: [] };
	} catch (err) {
		if (err.code !== 11000) throw err;
		const won = await StaffAbsence.findOne({ teacherId: user._id, date: body.date }).lean();
		return { absence: absenceView(won), alreadyMarked: true, covers: [] };
	}
};

exports.myAbsences = async (user, schoolId, { from, to }) => {
	const absences = await StaffAbsence.find({ schoolId, teacherId: user._id, date: { $gte: from, $lte: to } })
		.sort({ date: 1 })
		.lean();
	const covers = await CoverAssignment.find({ schoolId, absenceId: { $in: absences.map((a) => a._id) } }).lean();
	const names = await nameMap(covers.filter((c) => c.status === "accepted").map((c) => c.substituteId));

	return absences.map((a) => ({
		id: String(a._id),
		date: a.date,
		reasonCode: a.reasonCode,
		periods: a.periods.map((period) => {
			const c = covers.find((x) => String(x.absenceId) === String(a._id) && x.period === period);
			return {
				period,
				coverId: c ? String(c._id) : null,
				status: c?.status ?? null,
				substituteName: c?.status === "accepted" ? names.get(String(c.substituteId)) : null,
			};
		}),
	}));
};

exports.getCover = async (user, schoolId, id) => {
	const cover = await CoverAssignment.findOne({
		_id: id,
		schoolId,
		$or: [
			{ substituteId: user._id, status: { $in: ["proposed", "accepted"] } },
			{ originalTeacherId: user._id },
		],
	}).lean();
	if (!cover) throw notFound("Cover not found.");
	const slot = (await repository.getSlotsForDate(schoolId, cover.date)).find((s) => s.id === cover.slotId);
	if (!slot) throw notFound("Cover not found.");
	return {
		...coverView(cover, await coverNames([cover])),
		sectionId: slot.sectionId,
		sectionLabel: `${slot.class}${slot.section}`,
		startMinute: slot.startMinute,
		endMinute: slot.endMinute,
		originalTeacherId: String(cover.originalTeacherId),
	};
};

exports.respondCover = async (user, schoolId, id, accept) => {
	const asked = { _id: id, schoolId, substituteId: user._id };
	const cover = await CoverAssignment.findOne(asked).lean();
	if (!cover) throw notFound("Cover not found.");

	const change = accept
		? { $set: { status: "accepted" }, $inc: { version: 1 } }
		: {
				$push: { skipIds: user._id },
				$set: { status: "open", active: false, substituteId: null },
				$inc: { version: 1 },
			};
	const done = await CoverAssignment.findOneAndUpdate({ ...asked, status: "proposed", version: cover.version }, change, {
		new: true,
	}).lean();
	if (!done) return { conflict: true };
	return { cover: coverView(done, await coverNames([done])) };
};

exports.reportContext = async (user, schoolId, body) => {
	const me = String(user._id);
	const mine = (await repository.getSlotsForDate(schoolId, body.date)).filter(
		(s) => s.teacherId === me && (!body.slotId || s.id === body.slotId) && (!body.sectionId || s.sectionId === body.sectionId)
	);
	if (!mine.length) throw new AppError("You do not teach this class on that date.", 403);

	const sectionId = mine[0].sectionId;
	const target = body.slotId ?? sectionId;
	const event = await ProactiveContextEvent.findOneAndUpdate(
		{ dedupeKey: `${schoolId}|${body.kind}|${body.date}|${target}` },
		{
			$setOnInsert: {
				schoolId,
				kind: body.kind,
				date: body.date,
				slotId: body.slotId,
				sectionId,
				expectedCount: body.expectedCount,
				targetMinutes: body.targetMinutes,
				reportedBy: user._id,
				expireAt: new Date(`${addDays(body.date, 2)}T00:00:00Z`),
			},
		},
		{ upsert: true, new: true }
	).lean();
	return {
		id: String(event._id),
		kind: event.kind,
		date: event.date,
		slotId: event.slotId ?? null,
		sectionId: event.sectionId,
		expectedCount: event.expectedCount ?? null,
		targetMinutes: event.targetMinutes ?? null,
	};
};
