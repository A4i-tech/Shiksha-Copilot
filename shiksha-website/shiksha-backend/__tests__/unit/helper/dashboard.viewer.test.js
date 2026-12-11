const { describeViewer, buildViewer } = require("../../../helper/dashboard.viewer");
const SchoolDao = require("../../../dao/school.dao");

jest.mock("../../../dao/school.dao");

const FIELD_CHARTS = ["content_type_mix", "active_inactive_users"];
const FULL_CHARTS = [...FIELD_CHARTS, "lba_attempts_by_subject"];

const role = (name, scopeType, chartKeys, extra = {}) => ({
  name,
  scopeType,
  permissions: ["analytics.view", ...chartKeys.map((key) => `analytics.chart.${key}`)],
  isDeleted: false,
  ...extra,
});
const assign = (assignedRole, dep = null) => ({ role: assignedRole, dep });

const REGION = { state: "Telangana", zone: "Zone 1", district: "Vikarabad", block: "Bantwaram" };
const SCHOOLS = { s1: { name: "ZPHS THORMAMIDI", state: "Telangana", district: "Vikarabad", block: "Vikarabad" } };

describe("describeViewer areas", () => {
  it("shows state, district, block and school for a school level user", () => {
    const viewer = describeViewer([assign(role("Head Master", "SCHOOL", FIELD_CHARTS), "s1")], FIELD_CHARTS, SCHOOLS);
    expect(viewer).toEqual({ roles: ["Head Master"], areas: ["Telangana / Vikarabad / Vikarabad / ZPHS THORMAMIDI"], global: false });
  });

  it.each([
    ["STATE", FULL_CHARTS, "Telangana"],
    ["ZONE", FIELD_CHARTS, "Telangana / Zone 1"],
    ["DISTRICT", FIELD_CHARTS, "Telangana / Vikarabad"],
    ["BLOCK", FIELD_CHARTS, "Telangana / Vikarabad / Bantwaram"],
  ])("writes the area of a %s level user down to that level, and shows the zone only for a zone user", (scopeType, charts, label) => {
    const viewer = describeViewer([assign(role("Officer", scopeType, charts), REGION)], charts);
    expect(viewer.areas).toEqual([label]);
  });

  it("flags a global user and lists no areas", () => {
    const viewer = describeViewer([assign(role("Super Admin", "GLOBAL", FULL_CHARTS))], FULL_CHARTS);
    expect(viewer).toEqual({ roles: ["Super Admin"], areas: [], global: true });
  });

  it("flags a super user, whatever else the user holds", () => {
    const superUser = role("Root", "GLOBAL", [], { isSuperUser: true });
    const viewer = describeViewer([assign(superUser), assign(role("DEO", "DISTRICT", FIELD_CHARTS), REGION)], FULL_CHARTS);
    expect(viewer).toMatchObject({ roles: ["Root", "DEO"], areas: [], global: true });
  });

  it("flags a global user who also holds a district role, and lists no areas", () => {
    const viewer = describeViewer([
      assign(role("Programme Lead", "GLOBAL", FIELD_CHARTS)),
      assign(role("DEO", "DISTRICT", FIELD_CHARTS), REGION),
    ], FIELD_CHARTS);
    expect(viewer).toEqual({ roles: ["Programme Lead", "DEO"], areas: [], global: true });
  });

  it("lists every area when the user has several assignments, without repeating one", () => {
    const deo = role("DEO", "DISTRICT", FIELD_CHARTS);
    const viewer = describeViewer([
      assign(deo, REGION),
      assign(deo, { ...REGION, district: "Medak" }),
      assign(deo, REGION),
    ], FIELD_CHARTS);
    expect(viewer.areas).toEqual(["Telangana / Vikarabad", "Telangana / Medak"]);
    expect(viewer.roles).toEqual(["DEO"]);
  });

  it("shows no area for a user bound to nothing", () => {
    expect(describeViewer([assign(role("Observer", "UNBOUND", FIELD_CHARTS))], FIELD_CHARTS).areas).toEqual([]);
  });

  it("shows no area for a school that was deleted after the assignment", () => {
    const viewer = describeViewer([assign(role("Head Master", "SCHOOL", FIELD_CHARTS), "gone")], FIELD_CHARTS, SCHOOLS);
    expect(viewer.areas).toEqual([]);
  });

});

describe("describeViewer roles", () => {
  it("names only the roles that grant a chart of the board that is shown", () => {
    const viewer = describeViewer([
      assign(role("State Admin", "STATE", FULL_CHARTS), REGION),
      assign(role("Data Entry", "DISTRICT", ["lba_attempts_by_subject"]), REGION),
    ], FIELD_CHARTS);
    expect(viewer.roles).toEqual(["State Admin"]);
  });

  it("ignores roles that do not grant analytics.view, and deleted roles", () => {
    const noView = { name: "Trainer", scopeType: "DISTRICT", permissions: ["analytics.chart.content_type_mix"], isDeleted: false };
    const viewer = describeViewer([
      assign(noView, REGION),
      assign(role("Old DEO", "DISTRICT", FIELD_CHARTS, { isDeleted: true }), REGION),
    ], FIELD_CHARTS);
    expect(viewer).toEqual({ roles: [], areas: [], global: false });
  });

  it("names every role of the board, once each", () => {
    const viewer = describeViewer([
      assign(role("MEO", "BLOCK", FIELD_CHARTS), REGION),
      assign(role("BEO", "BLOCK", FIELD_CHARTS), REGION),
      assign(role("MEO", "BLOCK", FIELD_CHARTS), { ...REGION, block: "Marpalle" }),
    ], FIELD_CHARTS);
    expect(viewer.roles).toEqual(["MEO", "BEO"]);
    expect(viewer.areas).toEqual(["Telangana / Vikarabad / Bantwaram", "Telangana / Vikarabad / Marpalle"]);
  });
});

describe("buildViewer", () => {
  const user = { identity: { name: "Asha Rao" }, roles: [assign(role("Head Master", "SCHOOL", FIELD_CHARTS), "s1")] };

  it("loads the schools of the SCHOOL grants, once each, and describes the viewer", async () => {
    SchoolDao.prototype.getByIds.mockResolvedValue(SCHOOLS);
    const grants = [{ scopeType: "SCHOOL", dep: "s1" }, { scopeType: "SCHOOL", dep: "s1" }, { scopeType: "DISTRICT", dep: REGION }];

    const viewer = await buildViewer(user, grants, FIELD_CHARTS);

    expect(SchoolDao.prototype.getByIds).toHaveBeenCalledWith(["s1"]);
    expect(viewer).toEqual({ name: "Asha Rao", roles: ["Head Master"], areas: ["Telangana / Vikarabad / Vikarabad / ZPHS THORMAMIDI"], global: false });
  });
});
