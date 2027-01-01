const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");
const unifyUsers = require("../../../migrations/unify-users");
const builtinRoles = require("../../../config/builtin_roles.json");
const permissions = require("../../../config/permissions.json");

const USE_PERMS = ["proactive.use", "proactive.context.report"];
const MANAGE_PERMS = ["proactive.absence.manage", "proactive.config.manage"];
const TEACHER_ROLE_NAMES = ["Teacher", "Power Teacher"];

let server;

beforeAll(async () => {
  server = await MongoMemoryServer.create();
  await mongoose.connect(server.getUri());
});

afterAll(async () => {
  await mongoose.disconnect();
  await server.stop();
});

describe("proactive permissions config", () => {
  it("declares the four proactive permissions with SCHOOL scope", () => {
    for (const name of [...USE_PERMS, ...MANAGE_PERMS]) {
      const permission = permissions.find((item) => item.name === name);
      expect(permission).toBeDefined();
      expect(permission.scopes).toEqual(["SCHOOL"]);
    }
  });

  it("gives Teacher and Power Teacher both use permissions", () => {
    for (const roleName of TEACHER_ROLE_NAMES) {
      const role = builtinRoles.find((item) => item.name === roleName);
      expect(role).toBeDefined();
      for (const name of USE_PERMS) {
        expect(role.permissions).toContain(name);
      }
    }
  });

  it("gives no other role a use permission", () => {
    const others = builtinRoles.filter((item) => !TEACHER_ROLE_NAMES.includes(item.name));
    for (const role of others) {
      for (const name of USE_PERMS) {
        expect(role.permissions ?? []).not.toContain(name);
      }
    }
  });

  it("gives the manage permissions to no role", () => {
    for (const role of builtinRoles) {
      for (const name of MANAGE_PERMS) {
        expect(role.permissions ?? []).not.toContain(name);
      }
    }
  });
});

describe("seedBuiltinRoles (in-memory MongoDB)", () => {
  it("writes the use permissions and changes nothing on a re-run", async () => {
    const roles = mongoose.connection.db.collection("roles");
    await roles.deleteMany({});

    await unifyUsers.seedBuiltinRoles(mongoose.connection.db);
    const first = await roles.find({}).sort({ _id: 1 }).toArray();

    for (const roleName of TEACHER_ROLE_NAMES) {
      const role = first.find((item) => item.name === roleName);
      expect(role).toBeDefined();
      for (const name of USE_PERMS) {
        expect(role.permissions).toContain(name);
      }
    }

    await unifyUsers.seedBuiltinRoles(mongoose.connection.db);
    const second = await roles.find({}).sort({ _id: 1 }).toArray();

    const shape = (docs) => docs.map((doc) => ({
      id: String(doc._id),
      name: doc.name,
      permissions: [...(doc.permissions ?? [])].sort(),
      scopeType: doc.scopeType,
    }));
    expect(shape(second)).toEqual(shape(first));
  });
});
