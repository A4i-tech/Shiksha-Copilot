const formatApiReponse = require("../helper/response");
const timetableManager = require("../managers/timetable.manager");

exports.get = async (req, res) =>
	res.status(200).json(formatApiReponse(true, "Timetable fetched", await timetableManager.get(req.user)));

exports.put = async (req, res) =>
	res.status(200).json(formatApiReponse(true, "Timetable saved", await timetableManager.put(req.user, req.body.timetable)));
