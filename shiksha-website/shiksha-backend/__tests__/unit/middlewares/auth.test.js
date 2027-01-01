const jwt = require("jsonwebtoken");
const User = require("../../../models/user.model");
const {
  isAuthenticated,
  requireAnyPermission,
  requirePermission,
  requireUnscopedPermission,
} = require("../../../middlewares/auth");
const telemetry = require("../../../config/telemetry.identity");

jest.mock("jsonwebtoken");
jest.mock("../../../models/user.model");

function mockUserQuery(user) {
  const query = {
    populate: jest.fn().mockReturnThis(),
    then: (resolve, reject) => Promise.resolve(user).then(resolve, reject),
  };
  User.findById.mockReturnValue(query);
  return query;
}

describe("permission authentication middleware", () => {
  beforeEach(() => jest.clearAllMocks());

  it("rejects a request without a token", () => {
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() };
    isAuthenticated({ headers: {} }, res, jest.fn());
    expect(res.status).toHaveBeenCalledWith(401);
  });

  it("resolves scoped permissions for an authenticated user", async () => {
    const user = {
      roles: [{ role: { permissions: ["presentation.generate.lesson-plan"], scopeType: "SCHOOL", isDeleted: false }, dep: "school-1" }],
      isDeleted: false,
      isLoginAllowed: true,
    };
    mockUserQuery(user);
    jwt.verify.mockImplementation((_token, _secret, callback) => callback(null, { _id: "user-1" }));
    const req = { headers: { authorization: "token" } };
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() };
    const next = jest.fn();

    telemetry.requestContext(req, res, () => isAuthenticated(req, res, next));
    await new Promise(setImmediate);

    expect(req.user).toBe(user);
    expect(req.permissions).toContainEqual({ permission: "presentation.generate.lesson-plan", scopeType: "SCHOOL", dep: "school-1" });
    expect(next).toHaveBeenCalled();
  });

  it("accepts a Bearer token", async () => {
    mockUserQuery({ roles: [], isDeleted: false, isLoginAllowed: true });
    jwt.verify.mockImplementation((_token, _secret, callback) => callback(null, { _id: "user-1" }));
    const next = jest.fn();
    const req = { headers: { authorization: "Bearer abc" } };
    telemetry.requestContext(req, {}, () => isAuthenticated(req, {}, next));
    await new Promise(setImmediate);
    expect(jwt.verify.mock.calls[0][0]).toBe("abc");
    expect(next).toHaveBeenCalled();
  });

  it("rejects deleted users", async () => {
    mockUserQuery({
      roles: [{ role: { permissions: ["presentation.generate.lesson-plan"], scopeType: "SCHOOL", isDeleted: false }, dep: "school-1" }],
      isDeleted: true,
      isLoginAllowed: true,
    });
    jwt.verify.mockImplementation((_token, _secret, callback) => callback(null, { _id: "user-1" }));
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() };
    const req = { headers: { authorization: "token" } };
    telemetry.requestContext(req, res, () => isAuthenticated(req, res, jest.fn()));
    await new Promise(setImmediate);
    expect(res.status).toHaveBeenCalledWith(401);
  });

  it("enforces one permission", () => {
    const next = jest.fn();
    requirePermission("user.edit")({ permissions: [{ permission: "user.edit" }] }, { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() }, next);
    expect(next).toHaveBeenCalled();
  });

  it("rejects a missing permission", () => {
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() };
    requirePermission("user.edit")({ permissions: [] }, res, jest.fn());
    expect(res.status).toHaveBeenCalledWith(403);
  });

  it("enforces any permission", () => {
    const next = jest.fn();
    requireAnyPermission("user.edit", "role.assign")({ permissions: [{ permission: "user.edit" }] }, { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() }, next);
    expect(next).toHaveBeenCalled();
  });

  it("does not treat an organisational grant as an unscoped grant", () => {
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() };
    requireUnscopedPermission("role.manage")({ permissions: [{ permission: "role.manage", scopeType: "DISTRICT" }] }, res, jest.fn());
    expect(res.status).toHaveBeenCalledWith(403);
  });

  it.each(["GLOBAL", "UNBOUND"])("accepts a %s grant as unscoped", (scopeType) => {
    const next = jest.fn();
    requireUnscopedPermission("role.manage")({ permissions: [{ permission: "role.manage", scopeType }] }, {}, next);
    expect(next).toHaveBeenCalled();
  });
});

describe("isAuthenticated telemetry user", () => {
  let setTelemetryUser;

  // Resolves when the middleware answers (next or a response), inside the per-request store like the app.
  const authenticate = (authorization) => new Promise((resolve) => {
    const req = { headers: authorization ? { authorization } : {} };
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn(() => { resolve(res); return res; }) };
    telemetry.requestContext(req, res, () => isAuthenticated(req, res, () => resolve(res)));
  });

  beforeEach(() => {
    jest.clearAllMocks();
    setTelemetryUser = jest.spyOn(telemetry, "setTelemetryUser");
  });
  afterAll(() => setTelemetryUser.mockRestore());

  const verifiesAs = (payload) => jwt.verify.mockImplementation((_token, _secret, callback) => callback(null, payload));

  it("sets the user when the token is valid", async () => {
    mockUserQuery({ roles: [], isDeleted: false, isLoginAllowed: true });
    verifiesAs({ _id: "user-1" });
    await authenticate("token");
    expect(setTelemetryUser).toHaveBeenCalledWith("user-1");
  });

  it("does not set a user without a token", async () => {
    await authenticate(undefined);
    expect(setTelemetryUser).not.toHaveBeenCalled();
  });

  it("does not set a user for an invalid token", async () => {
    jwt.verify.mockImplementation((_token, _secret, callback) => callback(new Error("jwt expired")));
    const res = await authenticate("bad");
    expect(res.status).toHaveBeenCalledWith(401);
    expect(setTelemetryUser).not.toHaveBeenCalled();
  });

  it.each([
    ["a deleted account", { roles: [], isDeleted: true, isLoginAllowed: true }],
    ["an unknown account", null],
  ])("still sets the verified user when %s is rejected", async (_label, user) => {
    mockUserQuery(user);
    verifiesAs({ _id: "user-1" });
    const res = await authenticate("token");
    expect(res.status).toHaveBeenCalledWith(401);
    expect(setTelemetryUser).toHaveBeenCalledWith("user-1");
  });
});
