/**
 * Per-request user identity for Azure Application Insights.
 *
 * `requestContext` opens an AsyncLocalStorage store for every incoming request. `isAuthenticated` calls
 * `setTelemetryUser` once the JWT is verified, and from then on every span (dependencies, exceptions raised on
 * a span) and log record (trackException / trace) created in that request carries the user id:
 *   enduser.id        -> user_AuthenticatedId
 *   enduser.pseudo.id -> user_Id
 * The request span itself starts before authentication, so it is tagged directly when the user becomes known.
 *
 * Only the user's ObjectId is recorded (no name, email or phone). It is a plain span attribute, not OpenTelemetry
 * baggage, because baggage is propagated to outbound HTTP calls and would leak the id to third parties.
 */
const { AsyncLocalStorage } = require("node:async_hooks");
const { trace } = require("@opentelemetry/api");

const ATTR_AUTHENTICATED_USER_ID = "enduser.id";
const ATTR_PSEUDO_USER_ID = "enduser.pseudo.id";
const USER_ID_MAX_LENGTH = 64;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f]/g;

const storage = new AsyncLocalStorage();

const sanitizeUserId = value => {
	if (value === undefined || value === null) return undefined;
	const id = String(value).replace(CONTROL_CHARACTERS, "").slice(0, USER_ID_MAX_LENGTH);
	return id || undefined;
};

const identityAttributes = userId => ({
	[ATTR_AUTHENTICATED_USER_ID]: userId,
	[ATTR_PSEUDO_USER_ID]: userId,
});

/** Express middleware: mount before any route so the whole request runs inside the store. */
const requestContext = (req, res, next) => {
	storage.run({ userId: undefined, serverSpan: trace.getActiveSpan() }, next);
};

/** Call once the caller is authenticated. No-op outside a request or for an empty id. */
const setTelemetryUser = userId => {
	const store = storage.getStore();
	const id = sanitizeUserId(userId);
	if (!store || !id) return;
	store.userId = id;
	const { serverSpan } = store;
	if (serverSpan?.isRecording()) {
		serverSpan.setAttribute(ATTR_AUTHENTICATED_USER_ID, id);
		serverSpan.setAttribute(ATTR_PSEUDO_USER_ID, id);
	}
};

const currentTelemetryUserId = () => storage.getStore()?.userId;

// A telemetry hook must never break the request it observes.
const applyIdentity = target => {
	try {
		const userId = currentTelemetryUserId();
		if (userId) target.setAttributes(identityAttributes(userId));
	} catch {
		// ignore
	}
};

const identitySpanProcessor = {
	onStart: span => applyIdentity(span),
	onEnd: () => {},
	forceFlush: () => Promise.resolve(),
	shutdown: () => Promise.resolve(),
};

const identityLogRecordProcessor = {
	onEmit: logRecord => applyIdentity(logRecord),
	forceFlush: () => Promise.resolve(),
	shutdown: () => Promise.resolve(),
};

module.exports = {
	requestContext,
	setTelemetryUser,
	currentTelemetryUserId,
	sanitizeUserId,
	identitySpanProcessor,
	identityLogRecordProcessor,
	USER_ID_MAX_LENGTH,
};
