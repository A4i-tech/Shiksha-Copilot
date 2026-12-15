const formatApiReponse = require("../helper/response");
const proactiveManager = require("../managers/proactive.manager");

exports.config = async (req, res) =>
	res.status(200).json(formatApiReponse(true, "Proactive config fetched", await proactiveManager.config(req.user)));

exports.home = async (req, res) =>
	res.status(200).json(formatApiReponse(true, "Home fetched", await proactiveManager.home(req.user, req.proactiveSchoolId, req.query.date)));

exports.dismissCard = async (req, res) =>
	res.status(200).json(formatApiReponse(true, "Card dismissed", await proactiveManager.dismissCard(req.user, req.proactiveSchoolId, req.params.id)));

exports.keepOriginal = async (req, res) =>
	res.status(200).json(formatApiReponse(true, "Original kept", await proactiveManager.keepOriginal(req.user, req.proactiveSchoolId, req.params.id)));

exports.getPrefs = async (req, res) =>
	res.status(200).json(formatApiReponse(true, "Preferences fetched", await proactiveManager.getPrefs(req.user)));

exports.putPrefs = async (req, res) =>
	res.status(200).json(formatApiReponse(true, "Preferences saved", await proactiveManager.putPrefs(req.user, req.body)));

exports.inbox = async (req, res) =>
	res.status(200).json(formatApiReponse(true, "Inbox fetched", await proactiveManager.inbox(req.user, req.proactiveSchoolId)));

exports.markRead = async (req, res) =>
	res.status(200).json(formatApiReponse(true, "Marked as read", await proactiveManager.markRead(req.user, req.proactiveSchoolId, req.params.id)));

exports.calendar = async (req, res) =>
	res.status(200).json(formatApiReponse(true, "Calendar fetched", await proactiveManager.calendar(req.user, req.proactiveSchoolId, req.query.date)));
