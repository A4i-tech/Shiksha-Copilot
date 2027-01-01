const User = require("../models/user.model");
const { sectionId } = require("../helper/section.helper");

// ISO weekday: 1 = Monday ... 7 = Sunday. Parse as UTC so the local zone never shifts the date.
const isoWeekday = (date) => {
	const [y, m, d] = date.split("-").map(Number);
	return ((new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7) + 1;
};

const toMinutes = (hhmm) => {
	const [h, m] = hhmm.split(":").map(Number);
	return h * 60 + m;
};

// roles.dep is Mixed (number in the seed, ObjectId elsewhere). Match its string form, as schoolDependency does.
const schoolMatch = (schoolId) => ({
	$expr: {
		$in: [
			String(schoolId),
			{ $map: { input: "$roles", as: "r", in: { $toString: { $ifNull: ["$$r.dep", ""] } } } },
		],
	},
});

exports.getSlotsForDate = async (schoolId, date) => {
	const dayOfWeek = isoWeekday(date);
	const docs = await User.aggregate([
		{
			$match: {
				isDeleted: { $ne: true },
				"profiles.teacher": { $exists: true },
				"profiles.teacher.timetable": { $exists: true, $ne: [] },
				...schoolMatch(schoolId),
			},
		},
		{ $unwind: "$profiles.teacher.timetable" },
		{ $match: { "profiles.teacher.timetable.dayOfWeek": dayOfWeek } },
		{
			$set: {
				slot: "$profiles.teacher.timetable",
				cls: {
					$arrayElemAt: [
						{
							$filter: {
								input: "$profiles.teacher.classes",
								as: "c",
								cond: {
									$and: [
										{ $eq: ["$$c.class", "$profiles.teacher.timetable.class"] },
										{ $eq: ["$$c.section", "$profiles.teacher.timetable.section"] },
										{ $eq: ["$$c.name", "$profiles.teacher.timetable.subject"] },
									],
								},
							},
						},
						0,
					],
				},
			},
		},
		{ $match: { "cls.board": { $exists: true } } },
		{
			$project: {
				_id: 0,
				teacherId: { $toString: "$_id" },
				slot: 1,
				board: "$cls.board",
				medium: "$cls.medium",
			},
		},
	]);

	return docs.map(({ teacherId, slot, board, medium }) => ({
		id: `${teacherId}:${slot.dayOfWeek}:${slot.period}`,
		teacherId,
		sectionId: sectionId(String(schoolId), board, medium, slot.class, slot.section, slot.subject),
		class: slot.class,
		section: slot.section,
		subject: slot.subject,
		period: slot.period,
		fromTime: slot.fromTime,
		toTime: slot.toTime,
		startMinute: toMinutes(slot.fromTime),
		endMinute: toMinutes(slot.toTime),
	}));
};

exports.getTeachers = async (schoolId) => {
	const docs = await User.aggregate([
		{
			$match: {
				isDeleted: { $ne: true },
				"profiles.teacher": { $exists: true },
				...schoolMatch(schoolId),
			},
		},
		{
			$project: {
				_id: 0,
				id: { $toString: "$_id" },
				name: "$identity.name",
				classes: "$profiles.teacher.classes",
			},
		},
	]);

	return docs.map(({ id, name, classes }) => ({
		id,
		name,
		subjects: [...new Set((classes || []).map((c) => c.name))],
		classes: (classes || []).map((c) => ({ class: c.class, section: c.section, subject: c.subject, name: c.name })),
	}));
};
