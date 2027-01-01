// enduser.id -> user_AuthenticatedId, enduser.pseudo.id -> user_Id.
// Plain span attributes, not OpenTelemetry baggage: baggage is sent on outbound calls and would leak the id.
// The request span starts before auth, so it is tagged when the user becomes known. Spans and logs started
// before that are not backfilled; later ones are tagged on start.
const { AsyncLocalStorage } = require("node:async_hooks");
const { trace } = require("@opentelemetry/api");

const storage = new AsyncLocalStorage();

const identityAttributes = userId => ({ "enduser.id": userId, "enduser.pseudo.id": userId });

const requestContext = (req, res, next) => {
	storage.run({ userId: undefined, serverSpan: trace.getActiveSpan() }, next);
};

const setTelemetryUser = userId => {
	const store = storage.getStore();
	store.userId = String(userId);
	store.serverSpan?.setAttributes(identityAttributes(store.userId));
};

// Spans and logs also fire at SDK boot and from timers outside any request, where there is no store.
const currentTelemetryUserId = () => storage.getStore()?.userId;

const applyIdentity = target => {
	const userId = currentTelemetryUserId();
	if (userId) target.setAttributes(identityAttributes(userId));
};

const lifecycle = { forceFlush: () => Promise.resolve(), shutdown: () => Promise.resolve() };

const identitySpanProcessor = { ...lifecycle, onStart: span => applyIdentity(span), onEnd: () => {} };
const identityLogRecordProcessor = { ...lifecycle, onEmit: logRecord => applyIdentity(logRecord) };

module.exports = { requestContext, setTelemetryUser, currentTelemetryUserId, identitySpanProcessor, identityLogRecordProcessor };

// A share link's token is its capability. It must not sit in request telemetry: /api/public/s/<token>[/x] is
// recorded as /api/public/s/<redacted>. Ingress and gateway logs are outside this process (see the PR notes).
const SHARE_PATH = /(\/api\/public\/s\/)[^/?#\s"']+/g;
const redactShareUrl = (value) => (typeof value === "string" ? value.replace(SHARE_PATH, "$1<redacted>") : value);
const URL_ATTRIBUTES = ["url.full", "url.path", "http.url", "http.target", "http.route", "url.query"];
const redactSpan = (span) => {
	for (const key of URL_ATTRIBUTES) {
		const value = span.attributes?.[key];
		if (typeof value === "string" && value.includes("/api/public/s/")) {
			if (typeof span.setAttribute === "function" && !span.ended) span.setAttribute(key, redactShareUrl(value));
			else span.attributes[key] = redactShareUrl(value);
		}
	}
};
const shareTokenRedactionProcessor = { ...lifecycle, onStart: redactSpan, onEnd: redactSpan };
module.exports.redactShareUrl = redactShareUrl;
module.exports.shareTokenRedactionProcessor = shareTokenRedactionProcessor;
