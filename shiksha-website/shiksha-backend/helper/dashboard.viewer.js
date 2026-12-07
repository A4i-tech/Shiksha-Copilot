const { getRolePermissions } = require("./permission.helper");

const ANALYTICS_VIEW = "analytics.view";
const CHART_PERMISSION_PREFIX = "analytics.chart.";
const ALL_REGIONS = "All regions";
const SEPARATOR = " / ";

const unique = (list) => [...new Set(list)];

// The area an analytics.view grant covers, written from the state down to the level the role is bound to.
// A zone sits between state and district, but only a zone role shows it. Returns null when there is nothing to show.
// How each scope type writes its area, as the parts of the label. A school is read from the loaded school, the others from the grant.
const AREA_PARTS = {
  STATE: ({ dep }) => [dep.state],
  ZONE: ({ dep }) => [dep.state, dep.zone],
  DISTRICT: ({ dep }) => [dep.state, dep.district],
  BLOCK: ({ dep }) => [dep.state, dep.district, dep.block],
  SCHOOL: ({ school }) => (school ? [school.state, school.district, school.block, school.name] : []),
};

function areaLabel({ scopeType, dep }, schools) {
  if (scopeType === "GLOBAL") return ALL_REGIONS;
  const parts = dep == null ? [] : AREA_PARTS[scopeType]?.({ dep, school: schools[String(dep)] }) ?? [];
  return parts.filter(Boolean).join(SEPARATOR) || null;
}

// Ids of the schools the user is bound to, so the caller can load their names.
function schoolIdsOf(assignments) {
  return unique(assignments
    .filter((assignment) => !assignment.role.isDeleted && assignment.role.scopeType === "SCHOOL" && assignment.dep != null)
    .map((assignment) => String(assignment.dep)));
}

// What the leaders dashboard header says about the viewer. The areas come from the same analytics.view grants that limit the data,
// so the header always matches what the charts show. The roles are the ones that grant a chart of the board that is shown.
// `schools` maps a school id to { name, state, district, block }.
function describeViewer(assignments, boardChartKeys, schools = {}) {
  const boardPermissions = new Set(boardChartKeys.map((key) => CHART_PERMISSION_PREFIX + key));
  const roles = [];
  const areas = [];
  for (const assignment of assignments) {
    if (assignment.role.isDeleted) continue;
    const grants = getRolePermissions([assignment]);
    const viewGrants = grants.filter((grant) => grant.permission === ANALYTICS_VIEW);
    if (!viewGrants.length) continue;
    for (const grant of viewGrants) areas.push(areaLabel(grant, schools));
    if (grants.some((grant) => boardPermissions.has(grant.permission))) roles.push(assignment.role.name);
  }
  const shown = unique(areas.filter(Boolean));
  return { roles: unique(roles), areas: shown.includes(ALL_REGIONS) ? [ALL_REGIONS] : shown };
}

module.exports = { describeViewer, schoolIdsOf, ALL_REGIONS };
