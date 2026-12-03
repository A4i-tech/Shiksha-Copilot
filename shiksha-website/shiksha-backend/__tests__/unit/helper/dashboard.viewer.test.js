const { describeViewer, schoolIdsOf, ALL_REGIONS } = require("../../../helper/dashboard.viewer");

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
    expect(viewer).toEqual({ roles: ["Head Master"], areas: ["Telangana / Vikarabad / Vikarabad / ZPHS THORMAMIDI"] });
  });

  it("stops at the block for a block level user", () => {
    const viewer = describeViewer([assign(role("MEO", "BLOCK", FIELD_CHARTS), REGION)], FIELD_CHARTS);
    expect(viewer.areas).toEqual(["Telangana / Vikarabad / Bantwaram"]);
  });

  it("stops at the district for a district level user and leaves the zone out", () => {
    const viewer = describeViewer([assign(role("DEO", "DISTRICT", FIELD_CHARTS), REGION)], FIELD_CHARTS);
    expect(viewer.areas).toEqual(["Telangana / Vikarabad"]);
  });

  it("shows the zone only for a zone level user", () => {
    const viewer = describeViewer([assign(role("Zone Officer", "ZONE", FIELD_CHARTS), REGION)], FIELD_CHARTS);
    expect(viewer.areas).toEqual(["Telangana / Zone 1"]);
  });

  it("shows only the state for a state level user", () => {
    const viewer = describeViewer([assign(role("State Admin", "STATE", FULL_CHARTS), REGION)], FULL_CHARTS);
    expect(viewer.areas).toEqual(["Telangana"]);
  });

  it("says All regions for a global user instead of listing them", () => {
    const viewer = describeViewer([assign(role("Super Admin", "GLOBAL", FULL_CHARTS))], FULL_CHARTS);
    expect(viewer).toEqual({ roles: ["Super Admin"], areas: [ALL_REGIONS] });
  });

  it("says All regions for a super user, whatever else the user holds", () => {
    const superUser = role("Root", "GLOBAL", [], { isSuperUser: true });
    const viewer = describeViewer([assign(superUser), assign(role("DEO", "DISTRICT", FIELD_CHARTS), REGION)], FULL_CHARTS);
    expect(viewer.areas).toEqual([ALL_REGIONS]);
    expect(viewer.roles).toEqual(["Root", "DEO"]);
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

  it("shows no area for a user bound to nothing, a missing region or an unknown school", () => {
    expect(describeViewer([assign(role("Observer", "UNBOUND", FIELD_CHARTS))], FIELD_CHARTS).areas).toEqual([]);
    expect(describeViewer([assign(role("DEO", "DISTRICT", FIELD_CHARTS), null)], FIELD_CHARTS).areas).toEqual([]);
    expect(describeViewer([assign(role("Head Master", "SCHOOL", FIELD_CHARTS), "gone")], FIELD_CHARTS, SCHOOLS).areas).toEqual([]);
  });

  it("skips empty parts of a school place", () => {
    const schools = { s1: { name: "ZPHS A", state: "Telangana", district: "Vikarabad" } };
    const viewer = describeViewer([assign(role("Head Master", "SCHOOL", FIELD_CHARTS), "s1")], FIELD_CHARTS, schools);
    expect(viewer.areas).toEqual(["Telangana / Vikarabad / ZPHS A"]);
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
    expect(viewer).toEqual({ roles: [], areas: [] });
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

describe("schoolIdsOf", () => {
  it("returns the ids of the school bound assignments, once each, as strings", () => {
    const head = role("Head Master", "SCHOOL", FIELD_CHARTS);
    const ids = schoolIdsOf([
      assign(head, { toString: () => "s1" }),
      assign(head, "s1"),
      assign(head, null),
      assign(role("DEO", "DISTRICT", FIELD_CHARTS), REGION),
      assign(role("Old Head", "SCHOOL", FIELD_CHARTS, { isDeleted: true }), "s9"),
    ]);
    expect(ids).toEqual(["s1"]);
  });
});
