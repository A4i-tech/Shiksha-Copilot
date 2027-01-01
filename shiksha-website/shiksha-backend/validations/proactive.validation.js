const Joi = require("joi");
const validateRequest = require("./common.validation");
const { day } = require("./schedule.validation");

const date = day.required();
const cardTypes = ["brief", "nudge", "context"];

const markAbsent = Joi.object({
	date,
	periods: Joi.array().items(Joi.number().integer().min(1).max(12)).unique().optional(),
	reasonCode: Joi.string().valid("not_well", "personal", "training", "other").required(),
});

const respond = Joi.object({ accept: Joi.boolean().required() });

const contextEvent = Joi.object({
	kind: Joi.string().valid("shortened", "low-attendance", "rain").required(),
	date,
	slotId: Joi.string().pattern(/^[a-f0-9]{24}:[1-7]:\d{1,2}$/),
	sectionId: Joi.string().pattern(/^sec_[a-f0-9]{16}$/),
	expectedCount: Joi.number().integer().min(1).max(200),
	targetMinutes: Joi.number().integer().min(20).max(40),
})
	.nand("expectedCount", "targetMinutes")
	.or("slotId", "sectionId");

const prefs = Joi.object({
	mutedCardTypes: Joi.array().items(Joi.string().valid(...cardTypes)).unique().required(),
});

const objectIdParam = Joi.object({ id: Joi.string().hex().length(24).required() });

const dateQuery = Joi.object({ date });

const absenceRange = Joi.object({ from: date, to: date });

module.exports = {
	markAbsent,
	respond,
	contextEvent,
	validateDateQuery: validateRequest(dateQuery, "query"),
	validateObjectIdParam: validateRequest(objectIdParam, "params"),
	validatePrefs: validateRequest(prefs),
	validateMarkAbsent: validateRequest(markAbsent),
	validateRespond: validateRequest(respond),
	validateContextEvent: validateRequest(contextEvent),
	validateAbsenceRange: validateRequest(absenceRange, "query"),
};
