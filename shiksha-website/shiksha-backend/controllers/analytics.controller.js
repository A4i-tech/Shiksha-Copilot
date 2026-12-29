const AnalyticsManager = require("../managers/analytics.manager.js");
const BaseController = require("./base.controller.js");
const formatApiResponse = require("../helper/response.js");

/** @extends {BaseController<AnalyticsManager>} */
class AnalyticsController extends BaseController {
	constructor() {
		super(new AnalyticsManager());
	}

	async getSyncStatus(req, res) {
		const data = await this.manager.getSyncStatus();
		return res.status(200).json(formatApiResponse(true, "Sync status fetched successfully.", data));
	}

	async getDistrictDrill(req, res) {
		const data = await this.manager.getDistrictDrill(req.query.district, req.permissions);
		return res.status(200).json(formatApiResponse(true, "District drill-down fetched successfully.", data));
	}

	async createGuestToken(req, res) {
		const data = await this.manager.createGuestToken(req.user, req.permissions);
		return res.status(200).json(formatApiResponse(true, "Dashboard token created successfully.", data));
	}

	async saveBoard(req, res) {
		const data = await this.manager.saveBoard(req.body, req.user, req.permissions);
		return res.status(200).json(formatApiResponse(true, "Dashboard board saved successfully.", data));
	}

	// Public, read by the web app at start-up. Keeps its own response shape, which the Umami loader reads.
	getUmamiConfig(req, res) {
		const config = this.manager.getUmamiConfig();
		if (!config) return res.status(404).json({ error: "Umami is not configured" });
		return res.status(200).json(config);
	}
}

module.exports = AnalyticsController;
