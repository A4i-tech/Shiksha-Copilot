const Joi = require("joi");
const validateRequest = require("./common.validation");

const day = Joi.string()
	.pattern(/^\d{4}-\d{2}-\d{2}$/)
	.custom((value, helpers) => {
		const [year, month, date] = value.split("-").map(Number);
		const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
		const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
		if (month < 1 || month > 12 || date < 1 || date > days[month - 1]) {
			return helpers.error("any.invalid");
		}
		return value;
	});

const time = Joi.string().pattern(/^\d{2}:\d{2}$/);

const shape = {
	teacherId: Joi.string().required(),
	subject: Joi.string().required(),
	scheduleType: Joi.string().required(),
	isDeleted: Joi.boolean(),
	class: Joi.number().required(),
	board: Joi.string().required(),
	medium: Joi.string().required(),
	section: Joi.string().optional(),
	lessonId: Joi.string().required(),
	topic: Joi.string(),
	schoolId: Joi.string(),
	subTopic: Joi.string(),
	otherClass: Joi.string().allow(""),
	scheduleDateTime: Joi.array()
		.items({
			date: day.required(),
			fromTime: time.required(),
			toTime: time.required(),
		})
		.min(1)
		.required(),
};

const scheduleSchemaCreate = Joi.object({
	...shape,
});

const scheduleSchemaUpdate = Joi.object({
	...shape,
	_id: Joi.string().required(),
});

const validateScheduleCreate = validateRequest(scheduleSchemaCreate);
const validateScheduleUpdate = validateRequest(scheduleSchemaUpdate);

module.exports = {
	validateScheduleCreate,
	validateScheduleUpdate,
};
