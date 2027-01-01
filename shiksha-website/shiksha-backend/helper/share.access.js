// THE grant check. Every read of shared content goes through evaluateGrant: access is never inferred from
// tenant or school membership alone (R1). Pure: no database, no clock of its own.
const { SHAREABLE_KINDS } = require("./saved.work.constants");

const sid = (value) => (value == null ? "" : String(value));

/**
 * @param grant   share grant document (plain or mongoose)
 * @param item    saved item the grant points at, or null
 * @param viewer  { userId, schoolId } for a signed-in reader, { viaToken: true } for the public link route
 * @returns {{allowed: boolean, reason?: string, access?: string}}
 */
function evaluateGrant(grant, item, viewer, now = new Date()) {
  if (!grant) return { allowed: false, reason: "no_grant" };
  if (grant.revokedAt) return { allowed: false, reason: "revoked" };
  if (grant.expiresAt && new Date(grant.expiresAt).getTime() <= now.getTime()) return { allowed: false, reason: "expired" };
  if (!item || item.deletedAt) return { allowed: false, reason: "item_unavailable" };
  if (!SHAREABLE_KINDS.includes(item.kind)) return { allowed: false, reason: "not_shareable" };
  if (item.status !== "approved") return { allowed: false, reason: "not_approved" };
  if (sid(grant.savedItemId) !== sid(item._id ?? item.id)) return { allowed: false, reason: "wrong_item" };
  if (sid(grant.teacherId) !== sid(item.teacherId)) return { allowed: false, reason: "wrong_owner" };

  const v = viewer ?? {};
  switch (grant.audience) {
    case "link":
      // a link grants nothing to a signed-in reader who does not hold the link
      return v.viaToken === true ? { allowed: true, access: grant.access } : { allowed: false, reason: "needs_link" };
    case "school":
      return v.userId && v.schoolId && sid(v.schoolId) === sid(grant.schoolId)
        ? { allowed: true, access: grant.access }
        : { allowed: false, reason: "other_school" };
    case "named": {
      const listed = (grant.granteeTeacherIds ?? []).map(sid).includes(sid(v.userId));
      if (!v.userId || !listed) return { allowed: false, reason: "not_grantee" };
      if (sid(v.schoolId) !== sid(grant.schoolId)) return { allowed: false, reason: "other_school" };
      return { allowed: true, access: grant.access };
    }
    default:
      return { allowed: false, reason: "private" };
  }
}

// Whether the reader may make their own copy. View-only grants never allow it.
const mayCopy = (decision) => decision?.allowed === true && decision.access === "copy";

// What a link state is called in lists. Never anything about readers.
function grantState(grant, now = new Date()) {
  if (grant.revokedAt) return "revoked";
  if (grant.expiresAt && new Date(grant.expiresAt).getTime() <= now.getTime()) return "expired";
  return "active";
}

module.exports = { evaluateGrant, mayCopy, grantState };
