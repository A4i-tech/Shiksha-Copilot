const Joi = require("joi");
const validateRequest = require("./common.validation");

const day = Joi.string()
	.pattern(/^\d{4}-\d{2}-\d{2}$/)
	.custom((value, helpers) => (new Date(value).toISOString().slice(0, 10) === value ? value : helpers.error("any.invalid")));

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
			date: day,
			fromTime: Joi.string(),
			toTime: Joi.string(),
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
