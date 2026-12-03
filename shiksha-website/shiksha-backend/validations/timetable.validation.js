const Joi = require("joi");
const validateRequest = require("./common.validation");

const time = Joi.string().pattern(/^([01]\d|2[0-3]):[0-5]\d$/).required();
const minutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));

const slot = Joi.object({
	dayOfWeek: Joi.number().integer().min(1).max(7).required(),
	period: Joi.number().integer().min(1).max(12).required(),
	fromTime: time,
	toTime: time,
	class: Joi.number().required(),
	section: Joi.string().required(),
	subject: Joi.string().required(),
}).custom((s, helpers) =>
	minutes(s.fromTime) < minutes(s.toTime) ? s : helpers.message("fromTime must be before toTime. Fix the slot times.")
);

const timetableSchema = Joi.object({
	timetable: Joi.array().items(slot).required().custom((slots, helpers) => {
		for (const [i, a] of slots.entries()) {
			for (const b of slots.slice(i + 1)) {
				if (a.dayOfWeek === b.dayOfWeek && minutes(a.fromTime) < minutes(b.toTime) && minutes(b.fromTime) < minutes(a.toTime)) {
					return helpers.message(`Slots ${a.fromTime}-${a.toTime} and ${b.fromTime}-${b.toTime} overlap on day ${a.dayOfWeek}. Change one of the times.`);
				}
			}
		}
		return slots;
	}),
});

const validateTimetable = validateRequest(timetableSchema);

module.exports = { validateTimetable };
