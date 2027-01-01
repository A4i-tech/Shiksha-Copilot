const formatApiReponse = require("../helper/response");
const proactiveSystemManager = require("../managers/proactive.system.manager");

exports.state = async (req, res) =>
	res.status(200).json(formatApiReponse(true, "Proactive state fetched", await proactiveSystemManager.state(req.proactiveSchoolId, req.query.date)));

exports.applyEffects = async (req, res) =>
	res.status(200).json(formatApiReponse(true, "Effects applied", await proactiveSystemManager.applyEffects(req.proactiveSchoolId, req.body.effects)));
