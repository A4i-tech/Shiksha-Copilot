const Schedule = require("../models/schedule.model");
const mongoose = require("mongoose");
const ObjectId = mongoose.Types.ObjectId;
const User = require("../models/user.model");
const checkOverlap = require("../helper/overlap");
const { zonedToUtc, addDays } = require("../helper/school.time.helper");

class ScheduleAggregation {
	async getScheduleById(scheduleId) {
		try 
		{
			const pipeline = [
			{
				$match: {
					_id: new ObjectId(scheduleId),
				},
			},
			{
				$lookup: {
					from: "masterlessons",
					localField: "lessonId",
					foreignField: "_id",
					as: "lesson",
				},
			},
			{
				$unwind: "$lesson",
			},
			{
				$lookup: {
					from: "chapters",
					localField: "lesson.chapterId",
					foreignField: "_id",
					as: "lesson.chapter",
				},
			},
			{
				$unwind: {
					path: "$lesson.chapter",
					preserveNullAndEmptyArrays: true 
				}
			},
			{
				$lookup: {
					from: "mastersubjects",
					localField: "lesson.chapter.subjectId",
					foreignField: "_id",
					as: "lesson.subjects",
				},
			},
			{
				$unwind: {
					path: "$lesson.subjects",
					preserveNullAndEmptyArrays: true 
				}
			},
			{
				$project: {
					_id: 1,
					subject: 1,
					medium: 1,
					board: 1,
					section: 1,
					createdAt: 1,
					teacherId: 1,
					schoolId: 1,
					scheduleType: 1,
					isDeleted: 1,
					topic: 1,
					subTopic: 1,
					scheduleDateTime: 1,
					__v: 1,
					class: 1,
					otherClass: 1,
					updatedAt: 1,
					"lesson.name": 1,
					"lesson._id": 1,
					"lesson.chapter._id": 1,
					"lesson.chapter.topics":1,
					"lesson.chapter.orderNumber": 1,
					"lesson.subjects.name":1,
					"lesson.subjects.sem":1
				},
			},
		];

			let schedule = await Schedule.aggregate(pipeline);

			return schedule;
		} catch (err) {
			console.log("Error --> ScheduleAggregation --> getScheduleById()", err);
			throw err;
		}
	}

	async getAllSchedulesBasedOnTeacherId(teacherId) {
		try {
			let pipeline = [
				[
					{
						$match: {
							teacherId: new ObjectId(teacherId),
						},
					},
				],
			];

			let schedules = await Schedule.aggregate(pipeline);

			if (schedules) return schedules;

			return [];
		} catch (err) {
			console.log(
				"Error --> ScheduleAggregation --> getAllSchedulesBasedOnTeacherId"
			);
			throw err;
		}
	}

	async getBySchool(schoolId, teacherClasses, fromDate, toDate, teacherId, teacherSchedule) {
		try {
			schoolId = new ObjectId(schoolId);
			let getactiveUserSchedules = {
				"roles.dep": schoolId,
				isDeleted: false,
			};

			const activeTeachers = await User.find(getactiveUserSchedules);
			const activeTeacherIds = activeTeachers.map((teacher) => teacher._id);

			let match = {
				schoolId,
				class: {
					$in: teacherClasses,
				},
				isDeleted: false,
			};

			if (fromDate && toDate) {
				match = {
					...match,
					"scheduleDateTime.date": {
						$gte: new Date(fromDate),
						$lte: new Date(toDate),
					},
				};
			}

		
			if (teacherSchedule) {
				if (teacherSchedule === "true") {
					match.teacherId = teacherId;
				} else if (teacherSchedule === "false") {
					match.teacherId = { $in: activeTeacherIds.filter(id => !id.equals(teacherId)) };
				}
			}

			let pipeline = [
				{
					$match: match,
				},
				{
					$lookup: {
						from: "masterlessons",
						let: {
							lessonId: "$lessonId",
						},
						pipeline: [
							{
								$match: {
									$expr: {
										$eq: ["$_id", "$$lessonId"],
									},
								},
							},
							{
								$lookup: {
									from: "chapters",
									localField: "chapterId",
									foreignField: "_id",
									as: "chapter",
								},
							},
							{
								$unwind: "$chapter",
							},
							{
								$lookup: {
									from: "mastersubjects",
									localField: "chapter.subjectId",
									foreignField: "_id",
									as: "subjects",
								},
							},
							{
								$unwind: "$subjects",
							},
							{
								$project: {
									_id: 1,
									name: 1,
									"subjects.name":1,
									"subjects.sem":1,
					
								},
							},
						],
						as: "lesson",
					},
				},
				{
					$unwind: {
						path: "$lesson",
						preserveNullAndEmptyArrays: false,
					},
				},
				{
					$lookup: {
						from: "users",
						let: {
							teacherId: "$teacherId",
						},
						pipeline: [
							{
								$match: {
									$expr: {
										$eq: ["$_id", "$$teacherId"],
									},
								},
							},
							{
								$project: {
									_id: 1,
									name: "$identity.name",
									profileImage: 1,
								},
							},
						],
						as: "teacher",
					},
				},
				{
					$unwind: {
						path: "$teacher",
						preserveNullAndEmptyArrays: false,
					},
				},
			];

			let schedules = await Schedule.aggregate(pipeline);

			if (schedules) return schedules;

			return [];
		} catch (err) {
			console.log("Error --> ScheduleAggregation --> getBySchool");
			throw err;
		}
	}

	async getMySchedules(teacherId, date) {
		try {
			let match = {
				teacherId,
				isDeleted: false,
			};

			if (date) {
				match = {
					...match,
					scheduleDateTime: {
						$elemMatch: {
							date: {
								$gte: zonedToUtc(date, "00:00"),
								$lt: zonedToUtc(addDays(date, 1), "00:00"),
							},
						},
					},
				};
			}

			let pipeline = [
        {
          $match: match,
        },
        {
          $lookup: {
            from: "users",
            localField: "teacherId",
            foreignField: "_id",
            as: "teacher",
          },
        },
        {
          $lookup: {
            from: "mastersubjects",
            localField: "subject",
            foreignField: "subjectName",
            as: "subjects",
          },
        },
        {
          $addFields: {
            subjects: { $arrayElemAt: ["$subjects", 0] },
          },
        },
        {
          $unwind: {
            path: "$subjects",
            preserveNullAndEmptyArrays: true,
          },
        },
      ];

			let schedules = await Schedule.aggregate(pipeline);

			if (schedules) return schedules;

			return [];
		} catch (err) {
			console.log("Error --> ScheduleAggregation --> getMySchedules");
			throw err;
		}
	}

	async getParallelSchedules(
		schoolId,
		teacherClass,
		board,
		medium,
		teacherId,
		scheduleDateTime,
		scheduleId,
		section
	) {
		try {
			schoolId = new ObjectId(schoolId);

			const requested = scheduleDateTime.map((slot) => ({
				date: new Date(slot.date).toISOString().slice(0, 10),
				fromTime: slot.fromTime,
				toTime: slot.toTime,
			}));
			const days = requested.map((slot) => new Date(slot.date));
			const from = new Date(Math.min(...days));
			const to = new Date(Math.max(...days));
			to.setUTCDate(to.getUTCDate() + 1);

			const base = {
				schoolId,
				board,
				medium,
				isDeleted: false,
				"scheduleDateTime.date": { $gte: from, $lt: to },
			};
			if (scheduleId) base._id = { $ne: new ObjectId(scheduleId) };

			const teacherMatch = { ...base, teacherId };
			const classMatch = { ...base, class: teacherClass };
			if (section) classMatch.section = section;

			const hasConflict = (candidates) =>
				candidates.some((schedule) =>
					schedule.scheduleDateTime.some((slot) => {
						const date = new Date(slot.date).toISOString().slice(0, 10);
						const existing = { date, fromTime: slot.fromTime, toTime: slot.toTime };
						return requested.some(
							(req) => req.date === date && checkOverlap([req, existing])
						);
					})
				);

			if (hasConflict(await Schedule.find(teacherMatch))) {
				return {
					canSchedule: false,
					message: "The teacher already has a class scheduled at this time.",
				};
			}
			if (hasConflict(await Schedule.find(classMatch))) {
				return {
					canSchedule: false,
					message: "A class is scheduled at this time.",
				};
			}
			return {
				canSchedule: true,
				message: "No conflicts found for scheduling.",
			};
		} catch (err) {
			console.log("Error --> ScheduleAggregation --> getParallelSchedules", err);
			throw err;
		}
	}
}

const scheduleAggregation = new ScheduleAggregation();

module.exports = scheduleAggregation;
