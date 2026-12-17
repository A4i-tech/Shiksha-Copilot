const { getRolePermissions } = require("./permission.helper");
const { CHART_PERMISSION_PREFIX } = require("./dashboard.helper");
const { REGION_SCOPE_FIELDS } = require("../config/role.scope");
const SchoolDao = require("../dao/school.dao");

const ANALYTICS_VIEW = "analytics.view";
const SEPARATOR = " / ";

const schoolDao = new SchoolDao();

const unique = (list) => [...new Set(list)];

// The header reads state / district / block / school, so the zone is left out unless the role is bound to a zone.
function areaParts({ scopeType, dep }, schools) {
  if (scopeType === "UNBOUND" || dep == null) return [];
  if (scopeType === "SCHOOL") {
    const school = schools[dep]; // missing when the school was deleted after the assignment
    return school ? [school.state, school.district, school.block, school.name] : [];
  }
  return REGION_SCOPE_FIELDS[scopeType].filter((field) => field !== "zone" || scopeType === "ZONE").map((field) => dep[field]);
}

// Roles are the ones that grant a chart of the shown board, areas come from every analytics.view grant. The two lists are independent.
function describeViewer(assignments, boardChartKeys, schools = {}) {
  const boardPermissions = new Set(boardChartKeys.map((key) => CHART_PERMISSION_PREFIX + key));
  const roles = [];
  const areas = [];
  let global = false;
  for (const assignment of assignments) {
    const grants = getRolePermissions([assignment]);
    const viewGrants = grants.filter((grant) => grant.permission === ANALYTICS_VIEW);
    if (!viewGrants.length) continue;
    for (const grant of viewGrants) {
      if (grant.scopeType === "GLOBAL") global = true;
      else areas.push(areaParts(grant, schools).join(SEPARATOR));
    }
    if (grants.some((grant) => boardPermissions.has(grant.permission))) roles.push(assignment.role.name);
  }
  return { roles: unique(roles), areas: global ? [] : unique(areas.filter(Boolean)), global };
}

async function buildViewer(user, analyticsGrants, boardChartKeys) {
  const schoolIds = unique(analyticsGrants.filter((grant) => grant.scopeType === "SCHOOL").map((grant) => grant.dep));
  const schools = await schoolDao.getByIds(schoolIds);
  return { name: user.identity.name, ...describeViewer(user.roles, boardChartKeys, schools) };
}

module.exports = { describeViewer, buildViewer };
