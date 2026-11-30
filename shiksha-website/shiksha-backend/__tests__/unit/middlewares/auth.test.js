const jwt = require("jsonwebtoken");
const User = require("../../../models/user.model");
const {
  isAuthenticated,
  requireAnyPermission,
  requirePermission,
  requireUnscopedPermission,
} = require("../../../middlewares/auth");
const { requestContext, currentTelemetryUserId } = require("../../../config/telemetry.identity");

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

    isAuthenticated(req, res, next);
    await new Promise(setImmediate);

    expect(req.user).toBe(user);
    expect(req.permissions).toContainEqual({ permission: "presentation.generate.lesson-plan", scopeType: "SCHOOL", dep: "school-1" });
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
    isAuthenticated({ headers: { authorization: "token" } }, res, jest.fn());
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

describe("isAuthenticated telemetry identity", () => {
  const activeUser = {
    roles: [],
    isDeleted: false,
    isLoginAllowed: true,
  };
  const res = () => ({ status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() });
  const runInRequest = (req, response) => new Promise((resolve) => {
    requestContext(req, response, () => {
      const seen = { atEntry: currentTelemetryUserId() };
      isAuthenticated(req, response, () => resolve({ ...seen, onNext: currentTelemetryUserId() }));
      // 401 paths never call next(); resolve after the callback chain settles
      setTimeout(() => resolve({ ...seen, onNext: undefined, afterAuth: currentTelemetryUserId() }), 20);
    });
  });

  beforeEach(() => jest.clearAllMocks());

  it("sets the telemetry user to the authenticated user id", async () => {
    mockUserQuery(activeUser);
    jwt.verify.mockImplementation((_token, _secret, callback) => callback(null, { _id: "64b7f0c2a1b2c3d4e5f60718" }));

    const seen = await runInRequest({ headers: { authorization: "token" } }, res());

    expect(seen.atEntry).toBeUndefined();
    expect(seen.onNext).toBe("64b7f0c2a1b2c3d4e5f60718");
  });

  it("leaves the telemetry user unset when there is no token", async () => {
    const seen = await runInRequest({ headers: {} }, res());
    expect(seen.afterAuth).toBeUndefined();
  });

  it("leaves the telemetry user unset when the token is invalid", async () => {
    jwt.verify.mockImplementation((_token, _secret, callback) => callback(new Error("jwt expired")));
    const seen = await runInRequest({ headers: { authorization: "bad" } }, res());
    expect(seen.afterAuth).toBeUndefined();
  });

  it("still attributes the request to the verified user when the account is rejected", async () => {
    mockUserQuery({ ...activeUser, isDeleted: true });
    jwt.verify.mockImplementation((_token, _secret, callback) => callback(null, { _id: "64b7f0c2a1b2c3d4e5f60718" }));
    const response = res();

    const seen = await runInRequest({ headers: { authorization: "token" } }, response);

    expect(response.status).toHaveBeenCalledWith(401);
    expect(seen.afterAuth).toBe("64b7f0c2a1b2c3d4e5f60718");
  });

  it("does not throw when used without the request context middleware", async () => {
    mockUserQuery(activeUser);
    jwt.verify.mockImplementation((_token, _secret, callback) => callback(null, { _id: "user-1" }));
    const next = jest.fn();
    isAuthenticated({ headers: { authorization: "token" } }, res(), next);
    await new Promise(setImmediate);
    expect(next).toHaveBeenCalled();
  });
});
