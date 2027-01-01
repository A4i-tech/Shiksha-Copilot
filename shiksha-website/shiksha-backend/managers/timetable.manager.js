const AppError = require("../helper/app.error");
const User = require("../models/user.model");
const { sectionId } = require("../helper/section.helper");
const { schoolDependency } = require("../helper/permission.helper");

const findClass = (classes, s) =>
	classes.find((c) => c.class === s.class && c.section === s.section && c.name === s.subject);

const present = (user, teacher) => {
	const schoolId = schoolDependency(user.roles);
	return teacher.timetable.flatMap((s) => {
		const c = findClass(teacher.classes, s);
		return c ? [{ ...s.toObject(), sectionId: sectionId(schoolId, c.board, c.medium, s.class, s.section, s.subject) }] : [];
	});
};

exports.get = async (user) => {
	const doc = await User.findById(user._id);
	const teacher = doc.profiles.teacher;
	return teacher ? present(user, teacher) : [];
};

exports.put = async (user, timetable) => {
	const doc = await User.findById(user._id);
	const teacher = doc.profiles.teacher;
	if (!teacher) throw new AppError("This account has no teacher profile, so it has no timetable.", 403);
	timetable.forEach((s, i) => {
		if (!findClass(teacher.classes, s)) {
			throw new AppError(`Slot ${i + 1}: class ${s.class} section ${s.section} subject ${s.subject} is not in your classes. Add it in your class setup or fix the slot.`, 400);
		}
	});
	teacher.timetable = timetable;
	teacher.timetableSource = "teacher";
	teacher.timetableUpdatedAt = new Date();
	await doc.save();
	return present(user, teacher);
};
