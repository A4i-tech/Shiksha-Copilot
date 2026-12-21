const AppError = require("../helper/app.error");
const ScheduleDao = require("../dao/schedule.dao");
const formatApiReponse = require("../helper/response");
const BaseManager = require("./base.manager");
const overlap = require("../helper/overlap")
const { schoolDependency } = require("../helper/permission.helper");
const { isResourceAllowed } = require("../helper/scope.helper");
const School = require("../models/school.model");
const Schedule = require("../models/schedule.model");
const timetableManager = require("./timetable.manager");
const { sectionId } = require("../helper/section.helper");
const { localParts, zonedToUtc, addDays } = require("../helper/school.time.helper");

/** @extends {BaseManager<ScheduleDao>} */
class ScheduleManager extends BaseManager {
	constructor() {
		super(new ScheduleDao());
	}

	async create(req) {
		const teacherId = req.user._id;
		const schoolId = schoolDependency(req.user.roles);

		let { scheduleDateTime, class: teacherClass, board, medium } = req.body;

		if(overlap(scheduleDateTime)){
			return formatApiReponse(
				false,
				"Overlap in entries",
				null,
			);
		}

		let seenSlots = new Set();
		for (let entry of scheduleDateTime) {
			let { date, fromTime, toTime } = entry;

			if (fromTime === toTime) {
				return formatApiReponse(
					false,
					"fromTime and toTime cannot be the same",
					{ date, fromTime, toTime }
				);
			}

			let key = `${date}-${fromTime}-${toTime}`;
			if (seenSlots.has(key)) {
				return formatApiReponse(
					false,
					"Duplicate time slot detected",
					{ date, fromTime, toTime }
				);
			}
			seenSlots.add(key);
		}

		let parallelSchedules = await this.dao.getParallelSchedules(
			schoolId,
			teacherClass,
			board,
			medium,
			teacherId,
			scheduleDateTime,
			undefined,
			req.body.section
		);

		if (!parallelSchedules.canSchedule) {
			return formatApiReponse(
				false,
				"parallel schedules exist",
				parallelSchedules
			);
		}

		const sectionIdValue = req.body.section ? sectionId(String(schoolId), board, medium, teacherClass, req.body.section, req.body.subject) : undefined;
		let data = await this.dao.create({ ...req.body, teacherId, schoolId, sectionId: sectionIdValue });
		if (data) {
			return formatApiReponse(true, "schedule created successfully!", data);
		}

		return formatApiReponse(false, "failed to create schedule", data);
	}

	async update(scheduleId , data, user ) {
		let teacherId = user._id;

		let schedule = await this.dao.getById(scheduleId);

		if (!schedule) {
			return formatApiReponse(false, "Failed to update schedule info", null);
		}

		if (schedule.teacherId.toString() != teacherId.toString()) {
			return formatApiReponse(
				false,
				"You don't have permission to update the schedules of other teachers.",
				null
			);
		}

		const schoolId = schoolDependency(user.roles);

		let { scheduleDateTime, class: teacherClass, board, medium } = data;

		if(overlap(scheduleDateTime)){
			return formatApiReponse(
				false,
				"Overlap in entries",
				null
			);
		}

		let seenSlots = new Set();
		for (let entry of scheduleDateTime) {
			let { date, fromTime, toTime } = entry;

			// Check if fromTime is equal to toTime
			if (fromTime === toTime) {
				return formatApiReponse(
					false,
					"fromTime and toTime cannot be the same",
					{ date, fromTime, toTime }
				);
			}

			let key = `${date}-${fromTime}-${toTime}`;
			if (seenSlots.has(key)) {
				return formatApiReponse(
					false,
					"Duplicate time slot detected",
					{ date, fromTime, toTime }
				);
			}
			seenSlots.add(key);
		}

		let parallelSchedules = await this.dao.getParallelSchedules(
			schoolId,
			teacherClass,
			board,
			medium,
			teacherId,
			scheduleDateTime,
			scheduleId,
			data.section
		);

		if (!parallelSchedules.canSchedule) {
			return formatApiReponse(
				false,
				"parallel schedules exist",
				parallelSchedules
			);
		}

		const sectionIdValue = data.section ? sectionId(String(schoolId), board, medium, teacherClass, data.section, data.subject) : undefined;
		schedule = await this.dao.update(scheduleId, { ...data, teacherId, schoolId, sectionId: sectionIdValue });

		return formatApiReponse(true, "update success!", schedule);
	}

	async getAllSchedulesBasedOnTeacherId(teacherId) {
		let schedules = await this.dao.getAllSchedulesBasedOnTeacherId(
			teacherId
		);

		if (!schedules) {
			return formatApiReponse(false, "failed to get schedule info", null);
		}

		return formatApiReponse(true, "", schedules);
	}

	async getBySchool(user, fromDate, toDate, teacherClass ,teacherSchedule) {
		const teacherId = user._id;
		const schoolId = schoolDependency(user.roles);
		const classes = user.profiles.teacher.classes;

		let teacherClasses = [];

		if (teacherClass) {
			teacherClasses = [Number(teacherClass)];
		} else {
			for (let _class of classes) {
				if (!teacherClasses.includes(_class.class)) {
					teacherClasses.push(_class.class);
				}
			}
		}

		let schedules = await this.dao.getBySchool(
			schoolId,
			teacherClasses,
			fromDate,
			toDate,
			teacherId,
			teacherSchedule
		);

		if (!schedules) {
			return formatApiReponse(false, "failed to get schedule info", null);
		}

		return formatApiReponse(true, "", schedules);
	}

	async getMySchedules(teacherId, date) {
		let schedules = await this.dao.getMySchedules(teacherId, date);

		if (!schedules) {
			return formatApiReponse(false, "failed to get schedule info", null);
		}

		return formatApiReponse(true, "", schedules);
	}

	async getNow(user, nowIso) {
		const devNow = process.env.SHIKSHA_DEVTOOLS === "true" && nowIso ? new Date(nowIso) : null;
		if (devNow && isNaN(devNow)) throw new AppError("now must be an ISO date-time, for example 2026-12-02T10:00:00Z", 400);
		const { date, time } = localParts(devNow || new Date());
		const weekday = new Date(`${date}T00:00:00Z`).getUTCDay() || 7;
		const inSlot = (t) => t.fromTime <= time && time < t.toTime;
		const pick = (source, e, sec) => ({ inClass: true, source, until: e.toTime, class: e.class, section: e.section, subject: e.subject, sectionId: sec });
		const none = { inClass: false, source: "none", until: null, class: null, section: null, subject: null, sectionId: null };

		const slots = await timetableManager.get(user);
		if (slots.length) {
			const hit = slots.find((s) => s.dayOfWeek === weekday && inSlot(s));
			return formatApiReponse(true, "", hit ? pick("timetable", hit, hit.sectionId) : { ...none, source: "timetable" });
		}

		const schedules = await Schedule.find({
			teacherId: user._id,
			isDeleted: false,
			"scheduleDateTime.date": { $gte: zonedToUtc(date, "00:00"), $lt: zonedToUtc(addDays(date, 1), "00:00") },
		}).lean();
		for (const sch of schedules) {
			const t = sch.scheduleDateTime.find((x) => x.date >= zonedToUtc(date, "00:00") && x.date < zonedToUtc(addDays(date, 1), "00:00") && inSlot(x));
			if (t) {
				const sec = sch.section ? sectionId(String(sch.schoolId), sch.board, sch.medium, sch.class, sch.section, sch.subject) : null;
				return formatApiReponse(true, "", pick("schedule", { ...t, class: sch.class, section: sch.section || null, subject: sch.subject }, sec));
			}
		}
		return formatApiReponse(true, "", none);
	}

	async getById(req) {
		const schedule = await this.dao.getById(req.params.id);
		if (!schedule) return formatApiReponse(false, "Schedule not found", null);
		const school = await School.findById(schedule.schoolId).lean();
		if (!school) return formatApiReponse(false, "The school for this schedule does not exist. Choose another school or delete the schedule.", null);
		if (!isResourceAllowed(req.permissions, "schedule.view", school)) return formatApiReponse(false, "Schedule not found", null);
		return formatApiReponse(true, "", schedule);
	}

	async delete(req) {
		let { id, timeId } = req.params;

		let schedule = await this.dao.getOne({
			_id: id,
			teacherId: req.user._id,
			isDeleted: false,
		});

		if (!schedule) {
			return formatApiReponse(false, "failed to find schedule!", null);
		}

		let data = await this.dao.deleteDateTime(id, timeId);

		if (data.scheduleDateTime.length == 0) {
			data = await this.dao.delete(id);
		}

		if (!data) {
			return formatApiReponse(false, "failed to update schedule!", data);
		}

		return formatApiReponse(true, "schedule deleted successfully!", data);
	}
}

module.exports = ScheduleManager;
