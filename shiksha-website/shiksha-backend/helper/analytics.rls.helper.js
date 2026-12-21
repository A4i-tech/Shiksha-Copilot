// Pure SQL builders for the leaders dashboard. buildRlsClause() is the row-level security of the dashboard:
// the text it returns decides which rows a viewer can read, so its output is pinned by unit tests.

function sql(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

// Returns null when the viewer is unrestricted, otherwise a SQL condition on user_id.
function buildRlsClause(scopes) {
  if (scopes.some((scope) => scope.scopeType === "GLOBAL")) return null;
  const clauses = scopes.map((scope) => {
    if (scope.scopeType === "UNBOUND") return "FALSE";
    if (scope.scopeType === "SCHOOL") {
      return `user_id IN (SELECT user_id FROM dim_users WHERE school_id IN (SELECT school_id FROM dim_schools WHERE source_id = ${sql(scope.dep)}))`;
    }
    if (scope.dep == null) return "FALSE";
    const starts = {
      STATE: `SELECT s.region_id FROM dim_regions s WHERE s.type = 'state' AND s.name = ${sql(scope.dep.state)}`,
      ZONE: `SELECT z.region_id FROM dim_regions z JOIN dim_regions s ON z.parent_id = s.region_id WHERE z.type = 'zone' AND z.name = ${sql(scope.dep.zone)} AND s.name = ${sql(scope.dep.state)}`,
      DISTRICT: `SELECT d.region_id FROM dim_regions d WHERE d.type = 'district' AND d.name = ${sql(scope.dep.district)} AND d.parent_id = (SELECT region_id FROM dim_regions WHERE type = 'state' AND name = ${sql(scope.dep.state)})`,
      BLOCK: `SELECT b.region_id FROM dim_regions b JOIN dim_regions d ON b.parent_id = d.region_id WHERE b.type = 'block' AND b.name = ${sql(scope.dep.block)} AND d.type = 'district' AND d.name = ${sql(scope.dep.district)} AND d.parent_id = (SELECT region_id FROM dim_regions WHERE type = 'state' AND name = ${sql(scope.dep.state)})`,
    };
    return `user_id IN (SELECT user_id FROM dim_users WHERE region_id IN (WITH RECURSIVE scoped AS (${starts[scope.scopeType]} UNION ALL SELECT child.region_id FROM dim_regions child JOIN scoped parent ON child.parent_id = parent.region_id) SELECT region_id FROM scoped))`;
  });
  const validClauses = clauses.filter(Boolean);
  return validClauses.length ? `(${validClauses.join(" OR ")})` : "FALSE";
}

// Block-level lesson plan counts of one district, limited to the rows the viewer may read.
// rlsClause is the output of buildRlsClause(); "FALSE" is handled by the caller before the query is built.
function buildDistrictDrillSql(district, rlsClause) {
  const userFilter = rlsClause
    ? `AND ${rlsClause.replaceAll("user_id IN (SELECT", "du.user_id IN (SELECT")}`
    : "";
  return `
      SELECT b.name AS block_name, COALESCE(COUNT(DISTINCT flp.lp_id), 0) AS lp_count
      FROM dim_regions b
      JOIN dim_regions d ON b.parent_id = d.region_id AND d.type = 'district'
      JOIN dim_users du ON du.region_id = b.region_id
      LEFT JOIN fact_lesson_plans flp ON flp.user_id = du.user_id
      WHERE b.type = 'block' AND d.name = ${sql(district)} ${userFilter}
      GROUP BY b.name
      ORDER BY lp_count DESC
      LIMIT 50
    `;
}

module.exports = { sql, buildRlsClause, buildDistrictDrillSql };
