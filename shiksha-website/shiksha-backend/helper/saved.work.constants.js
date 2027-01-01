// Shared vocabulary for saved work, uploads and share grants (ticket #863, design 4.4.2 WS-1).

// Only artefacts can be saved here and shared. A class record (plan, check, gap, outcome, note,
// follow_up, class_record) and a lesson plan are never saved here, so they can never be shared:
// there is no row for a grant to point at.
const KINDS = Object.freeze(["explanation", "question-set", "activity", "handout", "upload"]);
const SHAREABLE_KINDS = KINDS;

// What journey-ai calls these in the workspace, and what the class record holds. Used to refuse a
// promotion with a clear message instead of a generic enum error.
const CLASS_RECORD_KINDS = Object.freeze([
  "plan", "check", "gap", "outcome", "note", "follow_up", "class_record", "class-record",
  "lesson-plan", "lesson_plan", "record", "diary",
]);
const CLASS_RECORD_SOURCES = Object.freeze(["ClassRecordEntry", "ClassRecord", "WorkspaceEntry", "TeacherLessonPlan"]);

const AUDIENCES = Object.freeze(["private", "named", "school", "link"]);
const ACCESS_LEVELS = Object.freeze(["view", "copy"]);
const LANGUAGES = Object.freeze(["en", "te", "both"]);
const ORIGINS = Object.freeze(["agent", "teacher_upload", "copied_from_share"]);
const STATUSES = Object.freeze(["draft", "approved"]);
const BLOCK_TYPES = Object.freeze(["heading", "paragraph", "list", "steps"]);
const BLOCK_ROLES = Object.freeze(["content", "teacher_note", "answer_key"]);
const UPLOAD_KINDS = Object.freeze(["concept-map", "chart", "worksheet", "notes", "other"]);
const RETENTION_POLICIES = Object.freeze(["until_deleted", "days"]);

// object-path part: the same characters journey-ai allows in an object key
const PATH_PART = /^[A-Za-z0-9_.@-]{1,80}$/;
const OBJECT_ID = /^[0-9a-f]{24}$/;
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{22}$/;
const UPLOAD_EXTS = Object.freeze(["jpg", "png", "pdf", "docx"]);

const DELETE_UNDO_SECONDS = 10;
const PURGE_AFTER_HOURS = 24;
const LINK_TTL_DAYS_DEFAULT = 180;
const READ_URL_SECONDS = 600;

module.exports = {
  KINDS, SHAREABLE_KINDS, CLASS_RECORD_KINDS, CLASS_RECORD_SOURCES, AUDIENCES, ACCESS_LEVELS, LANGUAGES, ORIGINS,
  STATUSES, BLOCK_TYPES, BLOCK_ROLES, UPLOAD_KINDS, RETENTION_POLICIES, PATH_PART, OBJECT_ID, TOKEN_SHAPE, UPLOAD_EXTS,
  DELETE_UNDO_SECONDS, PURGE_AFTER_HOURS, LINK_TTL_DAYS_DEFAULT, READ_URL_SECONDS,
};
