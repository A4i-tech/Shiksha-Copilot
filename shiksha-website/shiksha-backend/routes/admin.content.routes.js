// List routes take includeDeleted: 0 for live records only, 2 for deleted only, omitted for both.

const express = require("express");
const router = express.Router();

const asyncMiddleware = require("../middlewares/asyncMiddleware.js");
const {
	isAuthenticated,
	requirePermission,
} = require("../middlewares/auth.js");

const ChapterController = require("../controllers/chapter.controller.js");
const MasterLessonController = require("../controllers/master.lesson.controller.js");
const MasterResourceController = require("../controllers/master.resource.controller.js");
const QuestionController = require("../controllers/question.controller.js");

const { validateChapterUpdate, validateAssign, validateRequestChanges } = require("../validations/chapter.validation.js");
const validateRequest = require("../validations/common.validation.js");
const {
	bulkUploadSchema,
} = require("../validations/chapter.bulk.validation.js");

const validateChapterBulkUpload = validateRequest(bulkUploadSchema);
const {
	bulkUploadSchema: lessonPlanBulkUploadSchema,
} = require("../validations/master.lesson.bulk.validation.js");

const { chapterRefRow } = require("../validations/bulk.validation.helpers.js");
const validateChapterRef = validateRequest(chapterRefRow);
const validateLessonPlanBulkUpload = validateRequest(lessonPlanBulkUploadSchema);
const {
	validateMasterLessonUpdate,
} = require("../validations/master.lesson.validation.js");
const {
	validateMasterResourceUpdate,
} = require("../validations/master.resource.validation.js");
const {
	validateQuestionContentUpdate,
} = require("../validations/question.content.validation.js");
const {
	bulkUploadSchema: resourceBulkUploadSchema,
} = require("../validations/master.resource.bulk.validation.js");
const validateResourceBulkUpload = validateRequest(resourceBulkUploadSchema);
const {
	bulkUploadSchema: questionBulkUploadSchema,
} = require("../validations/question.bulk.validation.js");
const validateQuestionBulkUpload = validateRequest(questionBulkUploadSchema);

const chapterController = new ChapterController();
const masterLessonController = new MasterLessonController();
const masterResourceController = new MasterResourceController();
const questionController = new QuestionController();

// Every route below this line needs the `admin.ingest` permission.
router.use(
	"/admin/content",
	isAuthenticated,
	requirePermission("admin.ingest")
);

function registerEntity(segment, controller, updateValidator) {
	router.get(
		`/admin/content/${segment}`,
		asyncMiddleware(controller.getAll.bind(controller))
	);

	router.get(
		`/admin/content/${segment}/:id`,
		asyncMiddleware(controller.getById.bind(controller))
	);

	router.put(
		`/admin/content/${segment}/:id`,
		updateValidator,
		asyncMiddleware(controller.adminUpdate.bind(controller))
	);

	router.delete(
		`/admin/content/${segment}/:id`,
		asyncMiddleware(controller.delete.bind(controller))
	);

	router.patch(
		`/admin/content/${segment}/:id/restore`,
		asyncMiddleware(controller.activate.bind(controller))
	);
}

// Custom 10mb body limit: a chapter file can hold up to 500 chapters, more than the default limit.
const chapterUploadBody = express.json({ limit: "10mb" });

const allowNewChapter = (req, _res, next) => {
	req.createMissingChapter = true;
	next();
};

router.post(
	"/admin/content/chapters/bulk-upload",
	chapterUploadBody,
	validateChapterBulkUpload,
	asyncMiddleware(chapterController.bulkUpload.bind(chapterController))
);

router.post(
	"/admin/content/chapters",
	chapterUploadBody,
	asyncMiddleware(chapterController.adminCreate.bind(chapterController))
);

// Registered before the :id routes so "export" is never matched as an :id.
router.get(
	"/admin/content/chapters/export",
	asyncMiddleware(chapterController.exportCsv.bind(chapterController))
);

registerEntity("chapters", chapterController, validateChapterUpdate);

router.get(
	"/admin/content/curators",
	asyncMiddleware(chapterController.curators.bind(chapterController))
);

router.post(
	"/admin/content/chapters/:id/assign",
	validateAssign,
	asyncMiddleware(chapterController.assign.bind(chapterController))
);

router.post(
	"/admin/content/chapters/:id/unassign",
	asyncMiddleware(chapterController.unassign.bind(chapterController))
);

router.post(
	"/admin/content/chapters/:id/request-changes",
	validateRequestChanges,
	asyncMiddleware(chapterController.requestChanges.bind(chapterController))
);

// A record under review approves in one atomic step; going through restore + update
// would fail, since restore only accepts an approved-then-deleted record.
router.post(
	"/admin/content/chapters/:id/approve",
	asyncMiddleware(chapterController.approve.bind(chapterController))
);

// Registered before the :id routes below so "bulk-upload" is never matched as an :id.
router.post(
	"/admin/content/lesson-plans/bulk-upload",
	chapterUploadBody,
	allowNewChapter,
	validateLessonPlanBulkUpload,
	asyncMiddleware(masterLessonController.adminBulkUpload.bind(masterLessonController))
);

router.post(
	"/admin/content/lesson-plans",
	chapterUploadBody,
	allowNewChapter,
	validateChapterRef,
	asyncMiddleware(masterLessonController.adminCreate.bind(masterLessonController))
);

registerEntity("lesson-plans", masterLessonController, validateMasterLessonUpdate);

router.post(
	"/admin/content/lesson-plans/:id/approve",
	asyncMiddleware(masterLessonController.approve.bind(masterLessonController))
);

router.post(
	"/admin/content/resources/bulk-upload",
	chapterUploadBody,
	allowNewChapter,
	validateResourceBulkUpload,
	asyncMiddleware(masterResourceController.bulkUpload.bind(masterResourceController))
);

router.post(
	"/admin/content/resources",
	chapterUploadBody,
	allowNewChapter,
	validateChapterRef,
	asyncMiddleware(masterResourceController.adminCreate.bind(masterResourceController))
);

registerEntity("resources", masterResourceController, validateMasterResourceUpdate);

router.post(
	"/admin/content/resources/:id/approve",
	asyncMiddleware(masterResourceController.approve.bind(masterResourceController))
);

router.post(
	"/admin/content/questions/bulk-upload",
	chapterUploadBody,
	validateQuestionBulkUpload,
	asyncMiddleware(questionController.bulkUpload.bind(questionController))
);

router.post(
	"/admin/content/questions",
	chapterUploadBody,
	asyncMiddleware(questionController.adminCreate.bind(questionController))
);

registerEntity("questions", questionController, validateQuestionContentUpdate);

router.post(
	"/admin/content/questions/:id/approve",
	asyncMiddleware(questionController.approve.bind(questionController))
);

module.exports = router;
