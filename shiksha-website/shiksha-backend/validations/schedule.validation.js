const Joi = require("joi");
const validateRequest = require("./common.validation");

const shape = {
	teacherId: Joi.string().optional(),
	subject: Joi.string().required(),
	scheduleType: Joi.string().required(),
	isDeleted: Joi.boolean(),
	class: Joi.number().required(),
	board: Joi.string().required(),
	medium: Joi.string().required(),
	section: Joi.string().optional(),
	sectionId: Joi.string().pattern(/^sec_[0-9a-f]{16}$/).optional(),
	lessonId: Joi.string().hex().length(24).optional(),
	topic: Joi.string(),
	schoolId: Joi.string(),
	subTopic: Joi.string(),
	otherClass: Joi.string().allow(""),
	scheduleDateTime: Joi.array()
		.items({
			date: Joi.date(),
			fromTime: Joi.string().pattern(/^([01]\d|2[0-3]):[0-5]\d$/),
			toTime: Joi.string().pattern(/^([01]\d|2[0-3]):[0-5]\d$/),
			period: Joi.number().integer().min(1).max(12).optional(),
		})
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
