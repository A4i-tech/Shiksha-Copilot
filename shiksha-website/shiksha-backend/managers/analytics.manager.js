const BaseManager = require("./base.manager");
const DashboardConfigDao = require("../dao/dashboard.config.dao");
const AuditLogDao = require("../dao/audit.log.dao");
const analyticsService = require("../services/analytics.service");
const analyticsConfig = require("../config/analytics.config");
const logger = require("../config/loggers");
const AppError = require("../helper/app.error");
const { getPermission } = require("../helper/permission.helper");
const { buildRlsClause, buildDistrictDrillSql } = require("../helper/analytics.rls.helper");
const { grantedChartKeys, resolveDashboard, buildScope } = require("../helper/dashboard.helper");
const { buildViewer } = require("../helper/dashboard.viewer");
const { refreshBoards } = require("../helper/dashboard.sync");
const { saveBoard: persistBoard, chartsMismatch, undelegatable } = require("../helper/dashboard.boards");

// The ETL records its last successful run in the analytics database (etl_metadata).
// It is read through SQL Lab so this service needs no analytics DB credential.
const LAST_SYNC_SQL = "SELECT value FROM etl_metadata WHERE key = 'etl_last_sync'";

const NOT_CONFIGURED = "The analytics dashboard is not set up on this server. Ask an administrator to configure it.";
const TIMED_OUT = "The analytics service took too long to respond. Try again in a moment.";

/** @extends {BaseManager<DashboardConfigDao>} */
class AnalyticsManager extends BaseManager {
	constructor() {
		super(new DashboardConfigDao());
		this.auditLogDao = new AuditLogDao();
	}

	static #ensureConfigured() {
		if (!analyticsService.isConfigured()) throw new AppError(NOT_CONFIGURED, 503);
	}

	static #toAppError(err, action, failureMessage) {
		if (err instanceof AppError) return err;
		const timedOut = err?.code === "ECONNABORTED";
		// The logger prints the message only, so the request details go into it.
		const body = err?.response?.data === undefined ? undefined : JSON.stringify(err.response.data).slice(0, 300);
		const details = Object.entries({ url: err?.config?.url, status: err?.response?.status, body })
			.filter(([, value]) => value !== undefined)
			.map(([key, value]) => `${key}=${value}`)
			.join(", ");
		logger.error(`[analytics] ${action} failed: ${timedOut ? "timeout" : err.message}${details ? ` (${details})` : ""}`);
		return timedOut ? new AppError(TIMED_OUT, 503) : new AppError(failureMessage, 500);
	}

	#audit(eventType, user) {
		// Fire and forget: a failed audit entry must not fail the request.
		this.auditLogDao.create({
			eventType,
			status: "success",
			userId: user._id,
			name: user.identity.name || "Unknown",
		}).catch((err) => logger.error(`[analytics] audit log failed: ${err.message}`));
	}

	async getSyncStatus() {
		AnalyticsManager.#ensureConfigured();
		try {
			const rows = await analyticsService.runSql(LAST_SYNC_SQL);
			return { lastSyncAt: rows[0]?.value ?? null };
		} catch (err) {
			throw AnalyticsManager.#toAppError(err, "sync-status", "Could not read when the analytics data was last updated. Try again.");
		}
	}

	async getDistrictDrill(district, permissions) {
		AnalyticsManager.#ensureConfigured();
		const rlsClause = buildRlsClause(getPermission(permissions, "analytics.view"));
		if (rlsClause === "FALSE") return { district, blocks: [] };
		try {
			const rows = await analyticsService.runSql(buildDistrictDrillSql(district, rlsClause));
			return { district, blocks: rows.map((row) => ({ name: row.block_name, lpCount: Number(row.lp_count) })) };
		} catch (err) {
			throw AnalyticsManager.#toAppError(err, "district-drill", "Could not load the block data. Try again.");
		}
	}

	// The board that holds the charts of the viewer. The boards are synced from the provider when none fits.
	async #resolveBoard(chartKeys, userId) {
		await refreshBoards();
		let resolved = resolveDashboard(chartKeys, await this.dao.findAllBoards());
		if (!resolved) {
			await refreshBoards(true);
			resolved = resolveDashboard(chartKeys, await this.dao.findAllBoards());
		}
		if (!resolved) {
			logger.warn(`[analytics] no board holds the charts of user ${userId}: ${chartKeys.join(", ")}`);
			throw new AppError("No dashboard board holds your charts. Ask an administrator to add a board that includes them.", 503);
		}
		return resolved;
	}

	// Short-lived guest token scoped to the logged-in user, with the dashboards and the viewer header to show.
	async createGuestToken(user, permissions) {
		AnalyticsManager.#ensureConfigured();
		if (!user) throw new AppError("No authenticated user", 401);

		try {
			const analyticsGrants = getPermission(permissions, "analytics.view");
			const rlsClause = buildRlsClause(analyticsGrants);
			const chartKeys = grantedChartKeys(permissions);
			if (!chartKeys.length) throw new AppError("You do not have access to any dashboard charts. Ask an administrator to grant chart permissions.", 403);
			const { desktopUuid, mobileUuid, chartKeys: boardChartKeys } = await this.#resolveBoard(chartKeys, String(user._id));

			const name = user.identity.name || "";
			const payload = {
				user: {
					username: String(user._id),
					first_name: name.split(" ")[0] || "User",
					last_name: name.split(" ").slice(1).join(" "),
				},
				resources: [
					{ type: "dashboard", id: desktopUuid },
					...(mobileUuid ? [{ type: "dashboard", id: mobileUuid }] : []),
				],
				rls: rlsClause ? [{ clause: rlsClause }] : [],
			};

			const token = await analyticsService.createGuestToken(payload);
			this.#audit("Dashboard Token", user);

			return {
				token,
				dashboardUuid: desktopUuid,
				mobileDashboardUuid: mobileUuid,
				supersetUrl: analyticsConfig.url,
				scope: buildScope(analyticsGrants),
				viewer: await buildViewer(user, analyticsGrants, boardChartKeys),
			};
		} catch (err) {
			throw AnalyticsManager.#toAppError(err, "guest-token", "Could not open the dashboard. Try again.");
		}
	}

	// The embedded dashboard under `uuid` must hold exactly the charts of the board. A swapped uuid would expose restricted charts.
	async #assertBoardMatches(uuid, chartKeys) {
		const names = await analyticsService.getEmbeddedChartNames(uuid);
		if (names === null) throw new AppError(`UUID ${uuid} is not an embedded Superset dashboard. Check the UUID.`, 422);
		const mismatch = chartsMismatch(names, chartKeys);
		if (mismatch) throw new AppError(`UUID ${uuid}: ${mismatch}`, 422);
	}

	// Creates or updates one board row. The backend reads board ids only from MongoDB.
	async saveBoard(board, user, permissions) {
		const { chartKeys, desktopUuid, mobileUuid } = board;
		const blocked = undelegatable(chartKeys, permissions.map((grant) => grant.permission), Boolean(getPermission(permissions, "role.delegate")));
		if (blocked.length) throw new AppError(`You cannot grant permissions you do not hold: ${blocked.join(", ")}. Ask an administrator with role.delegate.`, 403);
		AnalyticsManager.#ensureConfigured();
		try {
			await this.#assertBoardMatches(desktopUuid, chartKeys);
			if (mobileUuid) await this.#assertBoardMatches(mobileUuid, chartKeys);
			const saved = await persistBoard(board);
			this.#audit("Dashboard Board Save", user);
			return saved;
		} catch (err) {
			throw AnalyticsManager.#toAppError(err, "save board", "Failed to save the dashboard board. Try again.");
		}
	}

	// Settings for the Umami usage tracker, or null when it is not configured.
	getUmamiConfig() {
		const { UMAMI_URL, UMAMI_WEBSITE_ID, UMAMI_RECORDER } = process.env;
		if (!UMAMI_URL || !UMAMI_WEBSITE_ID) return null;
		return { umamiUrl: UMAMI_URL, umamiWebsiteId: UMAMI_WEBSITE_ID, umamiRecorder: UMAMI_RECORDER === "true" };
	}
}

module.exports = AnalyticsManager;
