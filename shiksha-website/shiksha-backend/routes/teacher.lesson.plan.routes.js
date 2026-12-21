const express = require("express");
const router = express.Router();
const verifyWebhookSignature = require("../middlewares/webhook.signature.js");
const asyncMiddleware = require("../middlewares/asyncMiddleware.js");
const TeacherLessonPlanController = require("../controllers/teacher.lesson.plan.controller.js");
const { isAuthenticated, requirePermission } = require("../middlewares/auth.js");
const {
	validateTeacherLessonPlan,
	validateWebhook,
	validateRegenerate,
	retrySchema,
	generateSchema,
} = require("../validations/teacher.lesson.plan.validation.js");
const validateRequest = require("../validations/common.validation.js");

const teacherLessonPlanController = new TeacherLessonPlanController();

router.get(
	"/teacher-lesson-plan/list",
	isAuthenticated,
	validateTeacherLessonPlan,
	asyncMiddleware(
		teacherLessonPlanController.getByTeacherAndPagination.bind(
			teacherLessonPlanController
		)
	)
);

router.get(
	"/teacher-lesson-plan/monthly-count",
	isAuthenticated,
	asyncMiddleware(
		teacherLessonPlanController.getMonthlyCount.bind(
			teacherLessonPlanController
		)
	)
);

router.get(
    "/teacher-lesson-plan/regeneration-limit",
    isAuthenticated,
    asyncMiddleware(
        teacherLessonPlanController.getRegenerationLimit.bind(
            teacherLessonPlanController
        )
    )
);

router.post(
    "/teacher-lesson-plan/generate",
    isAuthenticated,
    requirePermission("lesson-plan.generate"),
    validateRequest(generateSchema),
    asyncMiddleware(
        teacherLessonPlanController.generateContent.bind(
            teacherLessonPlanController
        )
    )
);

router.post(
    "/teacher-lesson-plan/regenerate",
    isAuthenticated,
    requirePermission("lesson-plan.ai-enhance"),
    validateRegenerate,
    asyncMiddleware(
        teacherLessonPlanController.regenerateContent.bind(
            teacherLessonPlanController
        )
    )
);

router.post(
	"/teacher-lesson-plan/retry",
	isAuthenticated,
	requirePermission("lesson-plan.generate"),
	validateRequest(retrySchema),
	asyncMiddleware(
		teacherLessonPlanController.retryLessonPlan.bind(
			teacherLessonPlanController
		)
	)
);

router.post(
	"/teacher-lesson-plan/section-ai-edit",
	isAuthenticated,
	requirePermission("lesson-plan.ai-enhance"),
	asyncMiddleware(
		teacherLessonPlanController.sectionAiEdit.bind(
			teacherLessonPlanController
		)
	)
);

router.post(
	"/teacher-lesson-plan/plan-ai-edit",
	isAuthenticated,
	requirePermission("lesson-plan.ai-enhance"),
	asyncMiddleware(
		teacherLessonPlanController.planAiEdit.bind(
			teacherLessonPlanController
		)
	)
);

router.post(
    "/teacher-lesson-plan/webhook",
    verifyWebhookSignature,
    validateWebhook,
    asyncMiddleware(
        teacherLessonPlanController.handleWebhook.bind(
            teacherLessonPlanController
        )
    )
);

router.post(
    "/teacher-lesson-plan/lesson/:lessonPlanId/media",
	isAuthenticated,
    requirePermission("lesson-plan.edit"),
    asyncMiddleware(
        teacherLessonPlanController.lessonMediaUploads.bind(
            teacherLessonPlanController
        )
    )
);

router.delete(
    "/teacher-lesson-plan/lesson/:lessonPlanId/media",
	isAuthenticated,
    requirePermission("lesson-plan.edit"),
    asyncMiddleware(
        teacherLessonPlanController.deleteLessonMediaUploads.bind(
            teacherLessonPlanController
        )
    )
);

router.post(
    "/teacher-lesson-plan/resource/:resourcePlanId/media",
	isAuthenticated,
    requirePermission("lesson-resource.edit"),
    asyncMiddleware(
        teacherLessonPlanController.resourceMediaUploads.bind(
            teacherLessonPlanController
        )
    )
);

router.delete(
    "/teacher-lesson-plan/resource/:resourcePlanId/media",
	isAuthenticated,
    requirePermission("lesson-resource.edit"),
    asyncMiddleware(
        teacherLessonPlanController.deleteResourceMediaUploads.bind(
            teacherLessonPlanController
        )
    )
);

router.get(
	"/teacher-lesson-plan/exists/:lessonPlanId",
	isAuthenticated,
	asyncMiddleware(
		teacherLessonPlanController.checkIfLessonPlanExists.bind(
			teacherLessonPlanController
		)
	)
);


router.get(
	"/teacher-lesson-plan/lesson/:lessonPlanId",
	isAuthenticated,
	asyncMiddleware(
		teacherLessonPlanController.getLessonPlanById.bind(
			teacherLessonPlanController
		)
	)
);


router.get(
	"/teacher-lesson-plan/presentation/:lessonPlanId",
	isAuthenticated,
	asyncMiddleware(
		teacherLessonPlanController.getLessonPlanPresentation.bind(
			teacherLessonPlanController
		)
	)
);


router.post(
	"/teacher-lesson-plan/presentation/:lessonPlanId",
	isAuthenticated,
	requirePermission("presentation.generate.lesson-plan"),
	asyncMiddleware(
		teacherLessonPlanController.generateLessonPlanPresentation.bind(
			teacherLessonPlanController
		)
	)
);

router.get(
	"/teacher-lesson-plan/resource/:resourcePlanId",
	isAuthenticated,
	asyncMiddleware(
		teacherLessonPlanController.getResourcePlanById.bind(
			teacherLessonPlanController
		)
	)
);

router.delete(
	"/teacher-lesson-plan/lesson/:lessonPlanId",
	isAuthenticated,
	requirePermission("lesson-plan.delete"),
	asyncMiddleware(
		teacherLessonPlanController.deleteLessonPlan.bind(
			teacherLessonPlanController
		)
	)
);

router.delete(
	"/teacher-lesson-plan/resource/:resourcePlanId",
	isAuthenticated,
	requirePermission("lesson-resource.delete"),
	asyncMiddleware(
		teacherLessonPlanController.deleteResourcePlan.bind(
			teacherLessonPlanController
		)
	)
);


module.exports = router;
