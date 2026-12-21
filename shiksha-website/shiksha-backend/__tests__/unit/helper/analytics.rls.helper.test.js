// Golden values captured from buildRlsClause() as it was in routes/superset.routes.js before the analytics refactor (issue #769).
// They pin the row-level-security SQL of the leaders dashboard: any change to this text changes what a viewer can read.
const { sql, buildRlsClause } = require("../../../helper/analytics.rls.helper.js");

const LOC = { state: "Telangana", zone: "Zone 1", district: "Vikarabad", block: "Bantwaram" };
const SCHOOL_ID = "6650f1c2a1b2c3d4e5f60718";

describe("sql()", () => {
  it.each([
    ["abc", "'abc'"],
    ["O'Brien", "'O''Brien'"],
    ["a''b", "'a''''b'"],
    [42, "'42'"],
    ["", "''"],
    ["x' OR '1'='1", "'x'' OR ''1''=''1'"],
  ])("quotes %p as a SQL string literal", (value, expected) => {
    expect(sql(value)).toBe(expected);
  });
});

describe("buildRlsClause()", () => {
  it("returns the pinned SQL for a user with no analytics.view grant", () => {
    expect(buildRlsClause([])).toBe(
      "FALSE"
    );
  });

  it("returns the pinned SQL for GLOBAL (no restriction)", () => {
    expect(buildRlsClause([{ scopeType: "GLOBAL", dep: null }])).toBe(
      null
    );
  });

  it("returns the pinned SQL for GLOBAL together with scoped grants (GLOBAL wins)", () => {
    expect(buildRlsClause([{ scopeType: "STATE", dep: LOC }, { scopeType: "GLOBAL", dep: null }])).toBe(
      null
    );
  });

  it("returns the pinned SQL for UNBOUND", () => {
    expect(buildRlsClause([{ scopeType: "UNBOUND", dep: null }])).toBe(
      "(FALSE)"
    );
  });

  it("returns the pinned SQL for STATE", () => {
    expect(buildRlsClause([{ scopeType: "STATE", dep: LOC }])).toBe(
      "(user_id IN (SELECT user_id FROM dim_users WHERE region_id IN (WITH RECURSIVE scoped AS (SELECT s.region_id FROM dim_regions s WHERE s.type = 'state' AND s.name = 'Telangana' UNION ALL SELECT child.region_id FROM dim_regions child JOIN scoped parent ON child.parent_id = parent.region_id) SELECT region_id FROM scoped)))"
    );
  });

  it("returns the pinned SQL for ZONE", () => {
    expect(buildRlsClause([{ scopeType: "ZONE", dep: LOC }])).toBe(
      "(user_id IN (SELECT user_id FROM dim_users WHERE region_id IN (WITH RECURSIVE scoped AS (SELECT z.region_id FROM dim_regions z JOIN dim_regions s ON z.parent_id = s.region_id WHERE z.type = 'zone' AND z.name = 'Zone 1' AND s.name = 'Telangana' UNION ALL SELECT child.region_id FROM dim_regions child JOIN scoped parent ON child.parent_id = parent.region_id) SELECT region_id FROM scoped)))"
    );
  });

  it("returns the pinned SQL for DISTRICT", () => {
    expect(buildRlsClause([{ scopeType: "DISTRICT", dep: LOC }])).toBe(
      "(user_id IN (SELECT user_id FROM dim_users WHERE region_id IN (WITH RECURSIVE scoped AS (SELECT d.region_id FROM dim_regions d WHERE d.type = 'district' AND d.name = 'Vikarabad' AND d.parent_id = (SELECT region_id FROM dim_regions WHERE type = 'state' AND name = 'Telangana') UNION ALL SELECT child.region_id FROM dim_regions child JOIN scoped parent ON child.parent_id = parent.region_id) SELECT region_id FROM scoped)))"
    );
  });

  it("returns the pinned SQL for BLOCK", () => {
    expect(buildRlsClause([{ scopeType: "BLOCK", dep: LOC }])).toBe(
      "(user_id IN (SELECT user_id FROM dim_users WHERE region_id IN (WITH RECURSIVE scoped AS (SELECT b.region_id FROM dim_regions b JOIN dim_regions d ON b.parent_id = d.region_id WHERE b.type = 'block' AND b.name = 'Bantwaram' AND d.type = 'district' AND d.name = 'Vikarabad' AND d.parent_id = (SELECT region_id FROM dim_regions WHERE type = 'state' AND name = 'Telangana') UNION ALL SELECT child.region_id FROM dim_regions child JOIN scoped parent ON child.parent_id = parent.region_id) SELECT region_id FROM scoped)))"
    );
  });

  it("returns the pinned SQL for SCHOOL", () => {
    expect(buildRlsClause([{ scopeType: "SCHOOL", dep: SCHOOL_ID }])).toBe(
      "(user_id IN (SELECT user_id FROM dim_users WHERE school_id IN (SELECT school_id FROM dim_schools WHERE source_id = '6650f1c2a1b2c3d4e5f60718')))"
    );
  });

  it("returns the pinned SQL for SCHOOL with a numeric dep", () => {
    expect(buildRlsClause([{ scopeType: "SCHOOL", dep: 42 }])).toBe(
      "(user_id IN (SELECT user_id FROM dim_users WHERE school_id IN (SELECT school_id FROM dim_schools WHERE source_id = '42')))"
    );
  });

  it("returns the pinned SQL for STATE with no dep", () => {
    expect(buildRlsClause([{ scopeType: "STATE", dep: null }])).toBe(
      "(FALSE)"
    );
  });

  it("returns the pinned SQL for ZONE with no dep", () => {
    expect(buildRlsClause([{ scopeType: "ZONE", dep: null }])).toBe(
      "(FALSE)"
    );
  });

  it("returns the pinned SQL for DISTRICT with no dep", () => {
    expect(buildRlsClause([{ scopeType: "DISTRICT", dep: null }])).toBe(
      "(FALSE)"
    );
  });

  it("returns the pinned SQL for BLOCK with no dep", () => {
    expect(buildRlsClause([{ scopeType: "BLOCK", dep: null }])).toBe(
      "(FALSE)"
    );
  });

  it("returns the pinned SQL for SCHOOL with no dep (the dep is stringified)", () => {
    expect(buildRlsClause([{ scopeType: "SCHOOL", dep: null }])).toBe(
      "(user_id IN (SELECT user_id FROM dim_users WHERE school_id IN (SELECT school_id FROM dim_schools WHERE source_id = 'null')))"
    );
  });

  it("returns the pinned SQL for a state name with a quote", () => {
    expect(buildRlsClause([{ scopeType: "STATE", dep: { ...LOC, state: "O'Brien State" } }])).toBe(
      "(user_id IN (SELECT user_id FROM dim_users WHERE region_id IN (WITH RECURSIVE scoped AS (SELECT s.region_id FROM dim_regions s WHERE s.type = 'state' AND s.name = 'O''Brien State' UNION ALL SELECT child.region_id FROM dim_regions child JOIN scoped parent ON child.parent_id = parent.region_id) SELECT region_id FROM scoped)))"
    );
  });

  it("returns the pinned SQL for a block name with quotes", () => {
    expect(buildRlsClause([{ scopeType: "BLOCK", dep: { ...LOC, block: "Bant'wa''ram" } }])).toBe(
      "(user_id IN (SELECT user_id FROM dim_users WHERE region_id IN (WITH RECURSIVE scoped AS (SELECT b.region_id FROM dim_regions b JOIN dim_regions d ON b.parent_id = d.region_id WHERE b.type = 'block' AND b.name = 'Bant''wa''''ram' AND d.type = 'district' AND d.name = 'Vikarabad' AND d.parent_id = (SELECT region_id FROM dim_regions WHERE type = 'state' AND name = 'Telangana') UNION ALL SELECT child.region_id FROM dim_regions child JOIN scoped parent ON child.parent_id = parent.region_id) SELECT region_id FROM scoped)))"
    );
  });

  it("returns the pinned SQL for a school id that tries to break out of the literal", () => {
    expect(buildRlsClause([{ scopeType: "SCHOOL", dep: "x' OR '1'='1" }])).toBe(
      "(user_id IN (SELECT user_id FROM dim_users WHERE school_id IN (SELECT school_id FROM dim_schools WHERE source_id = 'x'' OR ''1''=''1')))"
    );
  });

  it("returns the pinned SQL for two scoped grants (joined with OR)", () => {
    expect(buildRlsClause([{ scopeType: "STATE", dep: LOC }, { scopeType: "DISTRICT", dep: { ...LOC, district: "Medak" } }])).toBe(
      "(user_id IN (SELECT user_id FROM dim_users WHERE region_id IN (WITH RECURSIVE scoped AS (SELECT s.region_id FROM dim_regions s WHERE s.type = 'state' AND s.name = 'Telangana' UNION ALL SELECT child.region_id FROM dim_regions child JOIN scoped parent ON child.parent_id = parent.region_id) SELECT region_id FROM scoped)) OR user_id IN (SELECT user_id FROM dim_users WHERE region_id IN (WITH RECURSIVE scoped AS (SELECT d.region_id FROM dim_regions d WHERE d.type = 'district' AND d.name = 'Medak' AND d.parent_id = (SELECT region_id FROM dim_regions WHERE type = 'state' AND name = 'Telangana') UNION ALL SELECT child.region_id FROM dim_regions child JOIN scoped parent ON child.parent_id = parent.region_id) SELECT region_id FROM scoped)))"
    );
  });

  it("returns the pinned SQL for UNBOUND together with SCHOOL", () => {
    expect(buildRlsClause([{ scopeType: "UNBOUND", dep: null }, { scopeType: "SCHOOL", dep: "abc" }])).toBe(
      "(FALSE OR user_id IN (SELECT user_id FROM dim_users WHERE school_id IN (SELECT school_id FROM dim_schools WHERE source_id = 'abc')))"
    );
  });

  it("returns the pinned SQL for every scoped type together", () => {
    expect(buildRlsClause([
      { scopeType: "STATE", dep: LOC },
      { scopeType: "ZONE", dep: LOC },
      { scopeType: "DISTRICT", dep: LOC },
      { scopeType: "BLOCK", dep: LOC },
      { scopeType: "SCHOOL", dep: "abc" },
      { scopeType: "UNBOUND", dep: null },
    ])).toBe(
      "(user_id IN (SELECT user_id FROM dim_users WHERE region_id IN (WITH RECURSIVE scoped AS (SELECT s.region_id FROM dim_regions s WHERE s.type = 'state' AND s.name = 'Telangana' UNION ALL SELECT child.region_id FROM dim_regions child JOIN scoped parent ON child.parent_id = parent.region_id) SELECT region_id FROM scoped)) OR user_id IN (SELECT user_id FROM dim_users WHERE region_id IN (WITH RECURSIVE scoped AS (SELECT z.region_id FROM dim_regions z JOIN dim_regions s ON z.parent_id = s.region_id WHERE z.type = 'zone' AND z.name = 'Zone 1' AND s.name = 'Telangana' UNION ALL SELECT child.region_id FROM dim_regions child JOIN scoped parent ON child.parent_id = parent.region_id) SELECT region_id FROM scoped)) OR user_id IN (SELECT user_id FROM dim_users WHERE region_id IN (WITH RECURSIVE scoped AS (SELECT d.region_id FROM dim_regions d WHERE d.type = 'district' AND d.name = 'Vikarabad' AND d.parent_id = (SELECT region_id FROM dim_regions WHERE type = 'state' AND name = 'Telangana') UNION ALL SELECT child.region_id FROM dim_regions child JOIN scoped parent ON child.parent_id = parent.region_id) SELECT region_id FROM scoped)) OR user_id IN (SELECT user_id FROM dim_users WHERE region_id IN (WITH RECURSIVE scoped AS (SELECT b.region_id FROM dim_regions b JOIN dim_regions d ON b.parent_id = d.region_id WHERE b.type = 'block' AND b.name = 'Bantwaram' AND d.type = 'district' AND d.name = 'Vikarabad' AND d.parent_id = (SELECT region_id FROM dim_regions WHERE type = 'state' AND name = 'Telangana') UNION ALL SELECT child.region_id FROM dim_regions child JOIN scoped parent ON child.parent_id = parent.region_id) SELECT region_id FROM scoped)) OR user_id IN (SELECT user_id FROM dim_users WHERE school_id IN (SELECT school_id FROM dim_schools WHERE source_id = 'abc')) OR FALSE)"
    );
  });
});

// Captured from the district-drill query text in routes/superset.routes.js before the refactor.
describe("buildDistrictDrillSql()", () => {
  const { buildDistrictDrillSql } = require("../../../helper/analytics.rls.helper.js");
  const golden = require("./fixtures/analytics.drill.golden.json");

  it.each([
    ["an unrestricted viewer (GLOBAL)", () => buildDistrictDrillSql("Nizamabad", buildRlsClause([{ scopeType: "GLOBAL" }])), "global"],
    ["a STATE viewer", () => buildDistrictDrillSql("Nizamabad", buildRlsClause([{ scopeType: "STATE", dep: LOC }])), "state"],
    ["a SCHOOL viewer", () => buildDistrictDrillSql("Nizamabad", buildRlsClause([{ scopeType: "SCHOOL", dep: "abc" }])), "school"],
    ["a viewer with two grants", () => buildDistrictDrillSql("Nizamabad", buildRlsClause([{ scopeType: "STATE", dep: LOC }, { scopeType: "SCHOOL", dep: "abc" }])), "twoScopes"],
    ["a district name with quote and brackets", () => buildDistrictDrillSql("O'Neil (East)", null), "quote"],
  ])("builds the pinned query for %s", (label, build, key) => {
    expect(build()).toBe(golden[key]);
  });
});
