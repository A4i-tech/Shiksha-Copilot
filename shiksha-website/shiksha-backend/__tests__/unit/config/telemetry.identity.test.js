const { trace } = require("@opentelemetry/api");
const {
	requestContext,
	setTelemetryUser,
	currentTelemetryUserId,
	sanitizeUserId,
	identitySpanProcessor,
	identityLogRecordProcessor,
	USER_ID_MAX_LENGTH,
} = require("../../../config/telemetry.identity");

const USER_A = "64b7f0c2a1b2c3d4e5f60718";
const USER_B = "64b7f0c2a1b2c3d4e5f60719";

const fakeSpan = () => ({
	attributes: {},
	isRecording: jest.fn(() => true),
	setAttribute: jest.fn(function (k, v) { this.attributes[k] = v; return this; }),
	setAttributes: jest.fn(function (a) { Object.assign(this.attributes, a); return this; }),
});

const fakeLogRecord = () => ({
	attributes: {},
	setAttributes: jest.fn(function (a) { Object.assign(this.attributes, a); return this; }),
});

const runRequest = (fn, serverSpan) => {
	jest.spyOn(trace, "getActiveSpan").mockReturnValue(serverSpan);
	return new Promise((resolve, reject) => {
		requestContext({}, {}, () => Promise.resolve().then(fn).then(resolve, reject));
	});
};

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

afterEach(() => jest.restoreAllMocks());

describe("sanitizeUserId", () => {
	it("keeps an ObjectId string unchanged", () => {
		expect(sanitizeUserId(USER_A)).toBe(USER_A);
	});

	it("stringifies ObjectId-like values", () => {
		expect(sanitizeUserId({ toString: () => USER_A })).toBe(USER_A);
	});

	it("strips control characters", () => {
		expect(sanitizeUserId(`ab\r\ncd\u0000\u001f\u007fef`)).toBe("abcdef");
	});

	it(`caps the value at ${USER_ID_MAX_LENGTH} characters`, () => {
		expect(sanitizeUserId("x".repeat(500))).toHaveLength(USER_ID_MAX_LENGTH);
	});

	it.each([undefined, null, "", "\n\t"])("returns undefined for %j", value => {
		expect(sanitizeUserId(value)).toBeUndefined();
	});
});

describe("outside a request", () => {
	it("setTelemetryUser is a harmless no-op", () => {
		expect(() => setTelemetryUser(USER_A)).not.toThrow();
		expect(currentTelemetryUserId()).toBeUndefined();
	});

	it("processors add nothing", () => {
		const span = fakeSpan();
		const log = fakeLogRecord();
		identitySpanProcessor.onStart(span);
		identityLogRecordProcessor.onEmit(log);
		expect(span.setAttributes).not.toHaveBeenCalled();
		expect(log.setAttributes).not.toHaveBeenCalled();
	});
});

describe("unauthenticated request", () => {
	it("has no user and processors add nothing", async () => {
		const span = fakeSpan();
		const log = fakeLogRecord();
		await runRequest(async () => {
			await sleep(1);
			expect(currentTelemetryUserId()).toBeUndefined();
			identitySpanProcessor.onStart(span);
			identityLogRecordProcessor.onEmit(log);
		}, fakeSpan());
		expect(span.setAttributes).not.toHaveBeenCalled();
		expect(log.setAttributes).not.toHaveBeenCalled();
	});

	it("ignores an empty or invalid user id", async () => {
		const server = fakeSpan();
		await runRequest(async () => {
			setTelemetryUser(undefined);
			setTelemetryUser("");
			expect(currentTelemetryUserId()).toBeUndefined();
		}, server);
		expect(server.setAttribute).not.toHaveBeenCalled();
	});

	it("calls next exactly once", () => {
		const next = jest.fn();
		requestContext({}, {}, next);
		expect(next).toHaveBeenCalledTimes(1);
	});
});

describe("authenticated request", () => {
	it("tags the request (server) span with the authenticated and pseudo user id", async () => {
		const server = fakeSpan();
		await runRequest(async () => setTelemetryUser(USER_A), server);
		expect(server.attributes).toEqual({ "enduser.id": USER_A, "enduser.pseudo.id": USER_A });
	});

	it("does not touch a server span that has stopped recording", async () => {
		const server = fakeSpan();
		server.isRecording.mockReturnValue(false);
		await runRequest(async () => setTelemetryUser(USER_A), server);
		expect(server.setAttribute).not.toHaveBeenCalled();
	});

	it("works when there is no active server span (SDK disabled)", async () => {
		await runRequest(async () => {
			setTelemetryUser(USER_A);
			expect(currentTelemetryUserId()).toBe(USER_A);
		}, undefined);
	});

	it("reaches spans and logs created later in the same request, across async hops", async () => {
		const span = fakeSpan();
		const log = fakeLogRecord();
		await runRequest(async () => {
			setTelemetryUser(USER_A);
			await sleep(5);
			await new Promise(resolve => setImmediate(resolve));
			await new Promise(resolve => process.nextTick(resolve));
			identitySpanProcessor.onStart(span);
			identityLogRecordProcessor.onEmit(log);
		}, fakeSpan());
		expect(span.attributes).toEqual({ "enduser.id": USER_A, "enduser.pseudo.id": USER_A });
		expect(log.attributes).toEqual({ "enduser.id": USER_A, "enduser.pseudo.id": USER_A });
	});

	it("reaches telemetry created before and after the user is known by the same store", async () => {
		const early = fakeSpan();
		const late = fakeSpan();
		await runRequest(async () => {
			identitySpanProcessor.onStart(early);
			setTelemetryUser(USER_A);
			identitySpanProcessor.onStart(late);
		}, fakeSpan());
		expect(early.attributes).toEqual({});
		expect(late.attributes["enduser.id"]).toBe(USER_A);
	});

	it("sanitizes the id before it reaches telemetry", async () => {
		const span = fakeSpan();
		await runRequest(async () => {
			setTelemetryUser(`${USER_A}\n`);
			identitySpanProcessor.onStart(span);
		}, fakeSpan());
		expect(span.attributes["enduser.id"]).toBe(USER_A);
	});
});

describe("concurrent requests", () => {
	it("never leak one user's id into another request", async () => {
		const spanA = fakeSpan();
		const spanB = fakeSpan();
		const spanAnon = fakeSpan();
		const serverA = fakeSpan();
		const serverB = fakeSpan();

		const requestA = runRequest(async () => {
			setTelemetryUser(USER_A);
			await sleep(20);
			identitySpanProcessor.onStart(spanA);
		}, serverA);
		const requestB = runRequest(async () => {
			await sleep(5);
			setTelemetryUser(USER_B);
			await sleep(5);
			identitySpanProcessor.onStart(spanB);
		}, serverB);
		const requestAnon = runRequest(async () => {
			await sleep(10);
			identitySpanProcessor.onStart(spanAnon);
		}, fakeSpan());
		await Promise.all([requestA, requestB, requestAnon]);

		expect(spanA.attributes["enduser.id"]).toBe(USER_A);
		expect(spanB.attributes["enduser.id"]).toBe(USER_B);
		expect(spanAnon.attributes).toEqual({});
		expect(serverA.attributes["enduser.id"]).toBe(USER_A);
		expect(serverB.attributes["enduser.id"]).toBe(USER_B);
	});

	it("does not bleed into code that runs after the request context ends", async () => {
		await runRequest(async () => setTelemetryUser(USER_A), fakeSpan());
		const span = fakeSpan();
		identitySpanProcessor.onStart(span);
		expect(span.setAttributes).not.toHaveBeenCalled();
	});
});

describe("processor lifecycle", () => {
	it("implements the no-op hooks the OpenTelemetry SDK calls", async () => {
		expect(() => identitySpanProcessor.onEnd()).not.toThrow();
		await expect(identitySpanProcessor.forceFlush()).resolves.toBeUndefined();
		await expect(identitySpanProcessor.shutdown()).resolves.toBeUndefined();
		await expect(identityLogRecordProcessor.forceFlush()).resolves.toBeUndefined();
		await expect(identityLogRecordProcessor.shutdown()).resolves.toBeUndefined();
	});

	it("never throws into the SDK even if a span rejects the attribute call", async () => {
		const span = fakeSpan();
		span.setAttributes.mockImplementation(() => { throw new Error("boom"); });
		await runRequest(async () => {
			setTelemetryUser(USER_A);
			expect(() => identitySpanProcessor.onStart(span)).not.toThrow();
		}, fakeSpan());
	});
});
