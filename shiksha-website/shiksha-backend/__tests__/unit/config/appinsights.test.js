jest.mock("applicationinsights", () => {
	const configuration = {
		setAzureMonitorOptions: jest.fn(() => configuration),
		start: jest.fn(() => configuration),
	};
	return {
		setup: jest.fn(() => configuration),
		defaultClient: { context: { tags: {}, keys: { cloudRole: "ai.cloud.role" } } },
		__configuration: configuration,
	};
});

const appInsights = require("applicationinsights");
const { initAppInsights } = require("../../../config/appinsights");
const { identitySpanProcessor, identityLogRecordProcessor } = require("../../../config/telemetry.identity");

describe("initAppInsights", () => {
	it("registers the identity processors before starting the SDK", () => {
		const order = [];
		appInsights.__configuration.setAzureMonitorOptions.mockImplementationOnce(opts => { order.push("options"); return appInsights.__configuration; });
		appInsights.__configuration.start.mockImplementationOnce(() => { order.push("start"); return appInsights.__configuration; });

		initAppInsights();

		expect(order).toEqual(["options", "start"]);
		const options = appInsights.__configuration.setAzureMonitorOptions.mock.calls[0][0];
		expect(options.spanProcessors).toEqual([identitySpanProcessor]);
		expect(options.logRecordProcessors).toEqual([identityLogRecordProcessor]);
	});
});
