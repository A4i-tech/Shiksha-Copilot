const handleError = require("../helper/handleError");
const formatApiReponse = require("../helper/response");
const ScheduleManager = require("../managers/schedule.manager");
const BaseController = require("./base.controller");

/** @extends {BaseController<ScheduleManager>} */
class ScheduleController extends BaseController {
	constructor() {
		super(new ScheduleManager());
	}

	async update(req, res) {
		const { _id } = req.body;

		req.body._id = undefined;

		const result = await this.manager.update(
			_id,
			req.body,
			req.user,
		);

		if (result.success) {
			return res.status(200).json(result);
		}

		handleError(result, res);
	}

	async getAllSchedulesBasedOnTeacherId(req, res) {
		const { teacherId } = req.params;

		const result = await this.manager.getAllSchedulesBasedOnTeacherId(
			teacherId
		);

		if (result.success) {
			return res.status(200).json(result);
		}

		handleError(result, res);
	}

	async getBySchool(req, res) {
		const { fromDate, toDate, teacherClass ,teacherSchedule } = req.query;

		const result = await this.manager.getBySchool(
			req.user,
			fromDate,
			toDate,
			teacherClass,
			teacherSchedule
		);

		if (result.success) {
			return res.status(200).json(result);
		}

		handleError(result, res);
	}

	async getNow(req, res) {
		const result = await this.manager.getNow(req.user, req.query.now);
		return res.status(200).json(result);
	}

	async getMySchedules(req, res) {
		const { date } = req.query;

		if (
			date !== undefined &&
			!(
				/^\d{4}-\d{2}-\d{2}$/.test(date) &&
				new Date(date + "T00:00:00Z").toISOString().slice(0, 10) === date
			)
		) {
			return res
				.status(400)
				.json(formatApiReponse(false, "date must be yyyy-MM-dd, for example 2026-12-02", null));
		}

		const result = await this.manager.getMySchedules(
			req.user._id,
			date
		);

		if (result.success) {
			return res.status(200).json(result);
		}

		handleError(result, res);
	}
}

module.exports = ScheduleController;
