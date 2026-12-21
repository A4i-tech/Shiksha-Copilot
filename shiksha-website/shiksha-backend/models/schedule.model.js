require("dotenv").config();
const mongoose = require("mongoose");
const User = require("./user.model");
const ObjectId = mongoose.Types.ObjectId;

const scheduleSchema = mongoose.Schema(
	{
		teacherId: {
			type: ObjectId,
			ref: User,
		},
		subject: {
			type: String,
		},
		schoolId: {
			type: ObjectId,
			ref: "School",
		},
		scheduleType: {
			type: String,
			enum: ["regular"],
		},
		isDeleted: {
			type: Boolean,
			default: false,
		},
		class: {
			type: Number,
		},
		medium: {
			type: String,
			required: true,
		},
		board: {
			type: String,
			required: true,
		},
		section: {
			type: String,
		},
		sectionId: { type: String, match: /^sec_[0-9a-f]{16}$/ },
		otherClass: {
			type: String,
			default: "",
		},
		topic: {
			type: String,
			default: "",
		},
		subTopic: {
			type: String,
			default: "",
		},
		lessonId: {
			ref: "TeacherLessonPlan",
			type: ObjectId,
		},
		scheduleDateTime: [
			{
				date: {
					type: Date,
				},
				fromTime: {
					type: String,
				},
				toTime: {
					type: String,
				},
				period: { type: Number, min: 1, max: 12 },
			},
		],
	},
	{ timestamps: true }
);

scheduleSchema.index({ teacherId: 1, isDeleted: 1, "scheduleDateTime.date": 1 }, { name: "idx_schedule_teacher_date" });
scheduleSchema.index({ schoolId: 1, class: 1, board: 1, medium: 1, isDeleted: 1, "scheduleDateTime.date": 1 }, { name: "idx_schedule_school_class_date" });
scheduleSchema.index({ sectionId: 1, "scheduleDateTime.date": 1 }, { partialFilterExpression: { sectionId: { $exists: true } }, name: "idx_schedule_section_date" });

const Schedule = mongoose.model("Schedule", scheduleSchema);

module.exports = Schedule;
