const { context } = require("@opentelemetry/api");
const { AsyncLocalStorageContextManager } = require("@opentelemetry/context-async-hooks");
const { BasicTracerProvider, InMemorySpanExporter, SimpleSpanProcessor } = require("@opentelemetry/sdk-trace-base");
const {
  requestContext,
  setTelemetryUser,
  identitySpanProcessor,
  identityLogRecordProcessor,
} = require("../../../config/telemetry.identity");

const USER_A = "64b7f0c2a1b2c3d4e5f60718";
const USER_B = "64b7f0c2a1b2c3d4e5f60719";
const TAGGED = (id) => ({ "enduser.id": id, "enduser.pseudo.id": id });

const exporter = new InMemorySpanExporter();
const tracer = new BasicTracerProvider({
  spanProcessors: [identitySpanProcessor, new SimpleSpanProcessor(exporter)],
}).getTracer("test");

const hop = () => new Promise((resolve) => setTimeout(resolve, 5));

// Mirrors the app: an HTTP server span is active when requestContext runs.
const runRequest = (fn) =>
  new Promise((resolve, reject) => {
    tracer.startActiveSpan("server", (server) => {
      requestContext({}, {}, () => {
        Promise.resolve()
          .then(() => fn(server))
          .finally(() => server.end())
          .then(resolve, reject);
      });
    });
  });

const attributesOf = (name) => exporter.getFinishedSpans().find((span) => span.name === name).attributes;

beforeAll(() => context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable()));
afterAll(() => context.disable());
beforeEach(() => exporter.reset());

describe("telemetry identity", () => {
  it("tags the request span once the user is known", async () => {
    await runRequest(async () => setTelemetryUser(USER_A));
    expect(attributesOf("server")).toMatchObject(TAGGED(USER_A));
  });

  it("tags spans and logs started after the user is known, across an async hop", async () => {
    const log = { setAttributes: jest.fn() };
    await runRequest(async () => {
      setTelemetryUser(USER_A);
      await hop();
      tracer.startSpan("db").end();
      identityLogRecordProcessor.onEmit(log);
    });
    expect(attributesOf("db")).toMatchObject(TAGGED(USER_A));
    expect(log.setAttributes).toHaveBeenCalledWith(TAGGED(USER_A));
  });

  it("does not tag spans started before the user is known", async () => {
    await runRequest(async () => {
      tracer.startSpan("early").end();
      setTelemetryUser(USER_A);
    });
    expect(attributesOf("early")).not.toHaveProperty("enduser.id");
  });

  it("keeps concurrent requests apart", async () => {
    const request = async (user, name, delay) => {
      await hop();
      setTelemetryUser(user);
      await new Promise((resolve) => setTimeout(resolve, delay));
      tracer.startSpan(name).end();
    };
    await Promise.all([runRequest(() => request(USER_A, "db-a", 20)), runRequest(() => request(USER_B, "db-b", 1))]);
    expect(attributesOf("db-a")).toMatchObject(TAGGED(USER_A));
    expect(attributesOf("db-b")).toMatchObject(TAGGED(USER_B));
  });

  it("adds no user for an unauthenticated request or outside a request", async () => {
    const log = { setAttributes: jest.fn() };
    await runRequest(async () => {
      await hop();
      tracer.startSpan("db").end();
      identityLogRecordProcessor.onEmit(log);
    });
    tracer.startSpan("boot").end();
    expect(attributesOf("server")).not.toHaveProperty("enduser.id");
    expect(attributesOf("db")).not.toHaveProperty("enduser.id");
    expect(attributesOf("boot")).not.toHaveProperty("enduser.id");
    expect(log.setAttributes).not.toHaveBeenCalled();
  });
});
