const AppError = require("../helper/app.error");
const { schoolDependency } = require("../helper/permission.helper");
const flags = require("../proactive/flags");
const repository = require("../proactive/repository");
const ProactiveCard = require("../models/proactive.card.model");
const ProactiveNotification = require("../models/proactive.notification.model");
const ProactivePrefs = require("../models/proactive.prefs.model");
const CoverAssignment = require("../models/cover.assignment.model");
const StaffAbsence = require("../models/staff.absence.model");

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
	return { enabled: await flags.isEnabled(schoolDependency(user.roles)) };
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
