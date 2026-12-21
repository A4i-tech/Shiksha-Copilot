const Joi = require("joi");
const AppError = require("../helper/app.error");

// Names the district drill-down may contain. The value still goes through sql() before it reaches a query.
const DISTRICT_NAME = /^[\w\s\-()',./]+$/;

const districtDrillSchema = Joi.object({
  district: Joi.string().trim().pattern(DISTRICT_NAME).required().messages({
    "any.required": "Send the district name in the district query parameter.",
    "string.empty": "Send the district name in the district query parameter.",
    "string.base": "The district name must be text.",
    "string.pattern.base": "The district name has characters that are not allowed. Use letters, numbers, spaces and - ( ) ' , . /",
  }),
}).unknown(true);

const validateDistrictDrill = (req, res, next) => {
  const { error, value } = districtDrillSchema.validate(req.query, { abortEarly: true });
  if (error) return next(new AppError(error.details[0].message, 400));
  req.query = { ...req.query, district: value.district };
  next();
};

module.exports = { validateDistrictDrill, DISTRICT_NAME };
