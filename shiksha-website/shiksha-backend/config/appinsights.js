const appInsights = require("applicationinsights");
const { identitySpanProcessor, identityLogRecordProcessor } = require("./telemetry.identity");

/** Starts Application Insights (connection string comes from APPLICATIONINSIGHTS_CONNECTION_STRING). */
const initAppInsights = () => {
	appInsights
		.setup()
		.setAzureMonitorOptions({
			spanProcessors: [identitySpanProcessor],
			logRecordProcessors: [identityLogRecordProcessor],
		})
		.start();
	appInsights.defaultClient.context.tags[appInsights.defaultClient.context.keys.cloudRole] = "shiksha-backend";
};

module.exports = { initAppInsights };
