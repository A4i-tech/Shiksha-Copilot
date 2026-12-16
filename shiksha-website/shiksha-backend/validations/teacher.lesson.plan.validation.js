const Joi = require("joi");

const validateTeacherLessonPlan = (req, res, next) => {
	if (req.query.filter) {
		let filter = req.query.filter;

		if (Object.keys(filter).length > 0 && !filter.type) {
			return res.status(400).json({
				success: false,
				data: false,
				message: "Filter 'type' is required",
			});
		}
	}
	next();
};

const objectId = Joi.string().hex().length(24).required();
const retrySchema = Joi.object({ regeneratedId: objectId, _id: objectId });

const JOURNEY_TEMPLATE_ID = "journey-period-plan";
const JOURNEY_VARIABLES = ["WARMUP_MIN", "EXPLAIN_MIN", "EXPECTED_ATTENDANCE", "ACTIVITY_MIN", "ROOM", "CHECK_MIN", "WRAPUP_MIN"];
const variableKey = /^[A-Z0-9_]+$/;

const journeyVariables = Object.fromEntries(
	JOURNEY_VARIABLES.map((name) => [
		name,
		Joi.string().required().messages({
			"any.required": `promptVariables must include ${name} when templateWorkFlowId is ${JOURNEY_TEMPLATE_ID}.`,
		}),
	])
);

const count = Joi.number().integer().min(1).max(120).allow(null);

const classContextSchema = Joi.object({
	period_minutes: Joi.number().valid(30, 45),
	class_size: count,
	expected_attendance: count,
	resources: Joi.object({
		projector: Joi.boolean(),
		chalk_only: Joi.boolean(),
		power: Joi.boolean(),
	}),
	weather: Joi.string().valid("normal", "rain", "heat").allow(null),
	language: Joi.string().valid("en", "te", "both"),
	section_minutes: Joi.object().pattern(Joi.string(), Joi.number().integer().min(1)),
	record_summary: Joi.string().max(1500).allow(null),
});

const generateSchema = Joi.object({
	templateWorkFlowId: Joi.string().valid(JOURNEY_TEMPLATE_ID),
	classContext: classContextSchema,
	promptVariables: Joi.object()
		.pattern(variableKey, Joi.string())
		.when("templateWorkFlowId", {
			is: JOURNEY_TEMPLATE_ID,
			then: Joi.object().keys(journeyVariables).required().messages({
				"any.required": `promptVariables is required when templateWorkFlowId is ${JOURNEY_TEMPLATE_ID}.`,
			}),
		}),
}).unknown(true);

module.exports = {
	retrySchema,
	generateSchema,
	validateTeacherLessonPlan,
};
