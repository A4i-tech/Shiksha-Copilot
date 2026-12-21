const Joi = require("joi");
const validateRequest = require("./common.validation");
const { day } = require("./schedule.validation");

const date = day.required();
const hexId = Joi.string().hex().length(24);
const cardTypes = ["brief", "nudge", "context"];

const stateQuery = Joi.object({ date });

const effectHead = Joi.object({
	kind: Joi.string().valid("card", "notification", "cover.assign", "cover.unavailable").required(),
	key: Joi.string().max(300).required(),
	data: Joi.object().required(),
}).unknown(true);

const cardData = Joi.object({
	type: Joi.string().valid(...cardTypes).required(),
	teacherId: hexId.required(),
	date: date,
	slotId: Joi.string(),
	title: Joi.string(),
	whyText: Joi.string(),
	ruleId: Joi.string(),
	payload: Joi.object(),
}).unknown(true);

const notificationData = Joi.object({
	type: Joi.string().valid("cover", "cover-update", "no-cover").required(),
	title: Joi.string().required(),
	body: Joi.string().allow(""),
	teacher_id: hexId.required(),
	cover_id: Joi.string().pattern(/^[a-f0-9]{24}:.+$/).required(),
}).unknown(true);

const coverFields = {
	absence_id: hexId.required(),
	slot_id: Joi.string().required(),
	date: date,
	period: Joi.number().integer().min(1).required(),
	subject: Joi.string().allow(""),
	original_teacher_id: hexId.required(),
};

const coverAssignData = Joi.object({
	...coverFields,
	substitute_id: hexId.required(),
	status: Joi.string().valid("proposed").required(),
	skip_ids: Joi.array().items(hexId).default([]),
}).unknown(true);

const coverUnavailableData = Joi.object({
	...coverFields,
	substitute_id: Joi.valid(null).required(),
	status: Joi.string().valid("unavailable").required(),
}).unknown(true);

const effectDataSchemas = {
	card: cardData,
	notification: notificationData,
	"cover.assign": coverAssignData,
	"cover.unavailable": coverUnavailableData,
};

const effects = Joi.object({ effects: Joi.array().required() });

module.exports = {
	effectHead,
	effectDataSchemas,
	validateStateQuery: validateRequest(stateQuery, "query"),
	validateEffects: validateRequest(effects),
};
