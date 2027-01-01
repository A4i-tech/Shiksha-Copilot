const { redactShareUrl, shareTokenRedactionProcessor } = require("../../../config/telemetry.identity");

describe("share token redaction in telemetry", () => {
  it("replaces the token in any url shape", () => {
    expect(redactShareUrl("https://h/api/public/s/Q3xv9bT0mY7aLpE2kRwZ1g")).toBe("https://h/api/public/s/<redacted>");
    expect(redactShareUrl("/api/public/s/Q3xv9bT0mY7aLpE2kRwZ1g/pdf?lang=te")).toBe("/api/public/s/<redacted>/pdf?lang=te");
    expect(redactShareUrl("/api/saved-items")).toBe("/api/saved-items");
    expect(redactShareUrl(undefined)).toBeUndefined();
  });
  it("rewrites the url attributes of a span", () => {
    const span = { attributes: { "url.full": "https://h/api/public/s/TOKENTOKENTOKENTOKEN12", "http.method": "GET" }, setAttribute(k, v) { this.attributes[k] = v; } };
    shareTokenRedactionProcessor.onStart(span);
    expect(span.attributes["url.full"]).toBe("https://h/api/public/s/<redacted>");
    expect(span.attributes["http.method"]).toBe("GET");
  });
});
