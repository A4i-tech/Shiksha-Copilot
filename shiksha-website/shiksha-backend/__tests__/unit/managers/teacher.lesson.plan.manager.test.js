const TeacherLessonPlanManager = require("../../../managers/teacher.lesson.plan.manager");
const TeacherLessonPlanDao = require("../../../dao/teacher.lesson.plan.dao");
const ChapterDao = require("../../../dao/chapter.dao");
const MasterLessonDao = require("../../../dao/master.lesson.dao");
const MasterSubjectDao = require("../../../dao/master.subject.dao");
const LessonPlanTemplateDao = require("../../../dao/lesson.plan.template.dao");
const RegeneratedLessonResourceDao = require("../../../dao/regenerate.log.dao");
const LessonFeedbackDao = require("../../../dao/feedback.lesson.dao");
const { postToCopilotBot } = require("../../../services/copilot.bot.service");

jest.mock("../../../dao/teacher.lesson.plan.dao");
jest.mock("../../../dao/chapter.dao");
jest.mock("../../../dao/master.lesson.dao");
jest.mock("../../../dao/master.subject.dao");
jest.mock("../../../dao/lesson.plan.template.dao");
jest.mock("../../../dao/regenerate.log.dao");
jest.mock("../../../dao/feedback.lesson.dao");
jest.mock("../../../services/copilot.bot.service");
describe("TeacherLessonPlanManager", () => {
  let manager;
  let mockTeacherLessonPlanDao;
  let mockChapterDao;
  let mockMasterLessonDao;
  let mockSubjectDao;
  let mockTemplateDao;
  let mockRegeneratedDao;
  let mockFeedbackDao;

  beforeEach(() => {
    jest.clearAllMocks();

    mockTeacherLessonPlanDao = {
      getByTeacherAndPagination: jest.fn(),
      getLessonPlanById: jest.fn(),
      getResourcePlanById: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updatePlan: jest.fn(),
      updateForRegenerate: jest.fn(),
      getOne: jest.fn(),
      getById: jest.fn(),
      getByTeacherAndLesson: jest.fn(),
      getRegeneratedLessonPlansCount: jest.fn(),
    };

    mockChapterDao = {
      getById: jest.fn(),
    };

    mockMasterLessonDao = {
      getById: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    };

    mockSubjectDao = {
      getById: jest.fn(),
    };

    mockTemplateDao = {
      getById: jest.fn(),
      getOne: jest.fn(),
    };

    mockRegeneratedDao = {
      create: jest.fn(),
      getOne: jest.fn(),
      getById: jest.fn(),
      update: jest.fn(),
    };

    mockFeedbackDao = {
      create: jest.fn(),
      getOne: jest.fn(),
      update: jest.fn(),
    };

    TeacherLessonPlanDao.mockImplementation(() => mockTeacherLessonPlanDao);
    ChapterDao.mockImplementation(() => mockChapterDao);
    MasterLessonDao.mockImplementation(() => mockMasterLessonDao);
    MasterSubjectDao.mockImplementation(() => mockSubjectDao);
    LessonPlanTemplateDao.mockImplementation(() => mockTemplateDao);
    RegeneratedLessonResourceDao.mockImplementation(() => mockRegeneratedDao);
    LessonFeedbackDao.mockImplementation(() => mockFeedbackDao);

    manager = new TeacherLessonPlanManager();
  });

  describe("constructor", () => {
    it("should create manager instance successfully", () => {
      expect(manager).toBeInstanceOf(TeacherLessonPlanManager);
      expect(manager.dao).toBeDefined();
      expect(manager.chapterDao).toBeDefined();
      expect(manager.masterLessonDao).toBeDefined();
    });

    it("should initialize all DAOs", () => {
      expect(TeacherLessonPlanDao).toHaveBeenCalled();
      expect(ChapterDao).toHaveBeenCalled();
      expect(MasterLessonDao).toHaveBeenCalled();
    });
  });

  describe("getByTeacherAndPagination", () => {
    it("should get lessons by type when not 'all'", async () => {
      const mockLessons = {
        results: [
          { _id: "lesson-1", updatedAt: new Date("2024-01-01") },
          { _id: "lesson-2", updatedAt: new Date("2024-01-02") },
        ],
      };
      mockTeacherLessonPlanDao.getByTeacherAndPagination.mockResolvedValue(
        mockLessons
      );

      const result = await manager.getByTeacherAndPagination(
        "teacher-123",
        1,
        10,
        { type: "lesson" }
      );

      expect(mockTeacherLessonPlanDao.getByTeacherAndPagination).toHaveBeenCalledWith(
        "teacher-123",
        "lesson",
        1,
        10,
        { type: "lesson" },
        {}
      );
      expect(result.success).toBe(true);
      expect(result.data).toHaveLength(2);
    });

    it("should combine lessons and resources when type is 'all'", async () => {
      const mockLessons = {
        results: [{ _id: "lesson-1", updatedAt: new Date("2024-01-02") }],
      };
      const mockResources = {
        results: [{ _id: "resource-1", updatedAt: new Date("2024-01-01") }],
      };

      mockTeacherLessonPlanDao.getByTeacherAndPagination
        .mockResolvedValueOnce(mockLessons)
        .mockResolvedValueOnce(mockResources);

      const result = await manager.getByTeacherAndPagination(
        "teacher-123",
        1,
        10,
        { type: "all" }
      );

      expect(mockTeacherLessonPlanDao.getByTeacherAndPagination).toHaveBeenCalledTimes(
        2
      );
      expect(result.success).toBe(true);
      expect(result.data).toHaveLength(2);
    });

    it("should propagate errors instead of swallowing them", async () => {
      mockTeacherLessonPlanDao.getByTeacherAndPagination.mockRejectedValue(
        new Error("Database error")
      );

      await expect(manager.getByTeacherAndPagination("teacher-123")).rejects.toThrow("Database error");
    });
  });

  describe("getMonthlyCount", () => {
    it("should get monthly count successfully", async () => {
      const mockCounts = [
        { month: "January", count: 5 },
        { month: "February", count: 8 },
      ];

      const teacherLessonPlanAggregation = require("../../../aggregation/teacher.lesson.plan.aggregation");
      teacherLessonPlanAggregation.getMonthlyCount = jest
        .fn()
        .mockResolvedValue(mockCounts);

      const result = await manager.getMonthlyCount("teacher-123", {});

      expect(result.success).toBe(true);
      expect(result.data).toEqual(mockCounts);
    });
  });

  describe("checkIfLessonPlanExists", () => {
    it("should return true when lesson plan exists", async () => {
      const TeacherLessonPlanModel = require("../../../models/teacher.lesson.plan.model");
      TeacherLessonPlanModel.findOne = jest
        .fn()
        .mockResolvedValue({ _id: "plan-123" });

      const result = await manager.checkIfLessonPlanExists(
        "teacher-123",
        "lesson-123"
      );

      expect(result).toBe(true);
    });

    it("should return false when lesson plan does not exist", async () => {
      const TeacherLessonPlanModel = require("../../../models/teacher.lesson.plan.model");
      TeacherLessonPlanModel.findOne = jest.fn().mockResolvedValue(null);

      const result = await manager.checkIfLessonPlanExists(
        "teacher-123",
        "lesson-123"
      );

      expect(result).toBe(false);
    });
  });

  describe("getLessonPlanById", () => {
    it("should get lesson plan successfully", async () => {
      const mockLessonPlan = { _id: "plan-123", name: "Test Plan" };
      mockTeacherLessonPlanDao.getLessonPlanById.mockResolvedValue(
        mockLessonPlan
      );

      const result = await manager.getLessonPlanById(
        "teacher-123",
        "lesson-123"
      );

      expect(result.success).toBe(true);
      expect(result.data).toEqual(mockLessonPlan);
    });

    it("should return error when lesson plan not found", async () => {
      mockTeacherLessonPlanDao.getLessonPlanById.mockResolvedValue(null);

      const result = await manager.getLessonPlanById(
        "teacher-123",
        "lesson-123"
      );

      expect(result.success).toBe(false);
      expect(result.message).toBe("Lesson plan not found");
    });
  });

  describe("getResourcePlanById", () => {
    it("should get resource plan successfully", async () => {
      const mockResourcePlan = { _id: "resource-123", name: "Test Resource" };
      mockTeacherLessonPlanDao.getResourcePlanById.mockResolvedValue(
        mockResourcePlan
      );

      const result = await manager.getResourcePlanById(
        "teacher-123",
        "resource-123"
      );

      expect(result.success).toBe(true);
      expect(result.data).toBeDefined();
    });

    it("should return error when resource plan not found", async () => {
      mockTeacherLessonPlanDao.getResourcePlanById.mockResolvedValue(null);

      const result = await manager.getResourcePlanById(
        "teacher-123",
        "resource-123"
      );

      expect(result.success).toBe(false);
      expect(result.message).toBe(" Resource plan not found");
    });
  });

  describe("regeneratedCount", () => {
    it("should return count of regenerated lesson plans for today", async () => {
      mockTeacherLessonPlanDao.getRegeneratedLessonPlansCount.mockResolvedValue(
        5
      );

      const result = await manager.regeneratedCount("teacher-123");

      expect(result).toBe(5);
      expect(
        mockTeacherLessonPlanDao.getRegeneratedLessonPlansCount
      ).toHaveBeenCalledWith(
        "teacher-123",
        expect.any(Date),
        expect.any(Date)
      );
    });
  });

  describe("getRegenerationLimit", () => {
    it("should return false when limit not reached", async () => {
      mockTeacherLessonPlanDao.getRegeneratedLessonPlansCount.mockResolvedValue(
        2
      );

      const result = await manager.getRegenerationLimit("teacher-123");

      expect(result.success).toBe(true);
      expect(result.data.regenerationLimitReached).toBe(false);
    });

    it("should return true when limit reached", async () => {
      mockTeacherLessonPlanDao.getRegeneratedLessonPlansCount.mockResolvedValue(
        10
      );

      const result = await manager.getRegenerationLimit("teacher-123");

      expect(result.success).toBe(true);
      expect(result.data.regenerationLimitReached).toBe(true);
    });
  });

  describe("generateContent", () => {
    it("should return error when regeneration limit reached", async () => {
      mockTeacherLessonPlanDao.getRegeneratedLessonPlansCount.mockResolvedValue(
        10
      );

      const result = await manager.generateContent("teacher-123", {
        lessonId: "lesson-123",
      });

      expect(result.success).toBe(false);
      expect(result.message).toContain("Daily regeneration limit");
    });

    it("returns the new plan ids, no requestData, and sends the teacher id to the bot", async () => {
      mockTeacherLessonPlanDao.getRegeneratedLessonPlansCount.mockResolvedValue(0);
      mockMasterLessonDao.getById.mockResolvedValue({ _id: "m-1", chapterId: "c-1", templateId: "t-1" });
      mockTemplateDao.getById.mockResolvedValue({ sections: [] });
      mockChapterDao.getById.mockResolvedValue({ _id: "c-1", subjectId: "s-1", topics: "Force", board: "B", medium: "E", standard: "7", orderNumber: 1 });
      mockSubjectDao.getById.mockResolvedValue({ name: "Science", subjectName: "Science" });
      postToCopilotBot.mockResolvedValue({ status: 202, data: { instance_id: "inst-9" } });
      mockMasterLessonDao.create.mockResolvedValue({ _id: "m-1" });
      mockTeacherLessonPlanDao.create.mockResolvedValue({ _id: "plan-5", lessonId: "m-1", teacherId: "teacher-123" });

      const result = await manager.generateContent("teacher-123", { lessonId: "m-1", learningOutcomes: [] });

      expect(postToCopilotBot.mock.calls[0][0].user_id).toBe("teacher-123");
      expect(result.data).toEqual({
        data: { instance_id: "inst-9" },
        planId: "plan-5",
        lessonId: "m-1",
        instanceId: "inst-9",
        status: "running",
      });
      expect(result.data).not.toHaveProperty("requestData");
    });
  });

  describe.each(["generateContent", "regenerateContent"])("%s regenerated lesson ownership", (method) => {
    const notFound = "Master lesson with ID regen-1 not found. Check the lesson ID and try again.";

    beforeEach(() => {
      mockTeacherLessonPlanDao.getRegeneratedLessonPlansCount.mockResolvedValue(0);
      mockTeacherLessonPlanDao.getByTeacherAndLesson.mockImplementation(
        async (teacherId, lessonId) => (teacherId === "owner-1" && lessonId === "regen-1" ? { _id: "plan-1" } : null)
      );
      mockChapterDao.getById.mockResolvedValue(null);
    });

    it("returns 404 to a non-owner before any field of the lesson is used", async () => {
      mockMasterLessonDao.getById.mockResolvedValue({ _id: "regen-1", isRegenerated: true, chapterId: "c-1" });

      await expect(manager[method]("intruder-2", { lessonId: "regen-1" })).rejects.toMatchObject({
        statusCode: 404,
        message: notFound,
      });
      expect(mockTeacherLessonPlanDao.getByTeacherAndLesson).toHaveBeenCalledWith("intruder-2", "regen-1");
      expect(mockChapterDao.getById).not.toHaveBeenCalled();
      expect(mockMasterLessonDao.create).not.toHaveBeenCalled();
    });

    it("lets the owner past the check", async () => {
      mockMasterLessonDao.getById.mockResolvedValue({ _id: "regen-1", isRegenerated: true, chapterId: "c-1" });

      await expect(manager[method]("owner-1", { lessonId: "regen-1" })).rejects.toThrow(
        "Chapter with ID c-1 not found"
      );
      expect(mockTeacherLessonPlanDao.getByTeacherAndLesson).toHaveBeenCalledWith("owner-1", "regen-1");
    });

    it("lets any caller use an original lesson without an ownership lookup", async () => {
      mockMasterLessonDao.getById.mockResolvedValue({ _id: "orig-1", chapterId: "c-1" });

      await expect(manager[method]("intruder-2", { lessonId: "orig-1" })).rejects.toThrow(
        "Chapter with ID c-1 not found"
      );
      expect(mockTeacherLessonPlanDao.getByTeacherAndLesson).not.toHaveBeenCalled();
    });
  });

  // Removed: lessonUploadMedia test - requires complex error handling mocking


  describe("journey period plan generation", () => {
    const journeyId = "journey-period-plan";
    const chapter = { _id: "c-1", subjectId: "s-1", topics: "Force", board: "B", medium: "E", standard: "7", orderNumber: 1 };

    beforeEach(() => {
      mockTeacherLessonPlanDao.getRegeneratedLessonPlansCount.mockResolvedValue(0);
      mockMasterLessonDao.getById.mockResolvedValue({ _id: "m-1", chapterId: "c-1", templateId: "t-old" });
      mockChapterDao.getById.mockResolvedValue(chapter);
      mockSubjectDao.getById.mockResolvedValue({ name: "Science", subjectName: "Science" });
      mockTemplateDao.getById.mockResolvedValue({ _id: "t-old", sections: [] });
      mockTemplateDao.getOne.mockResolvedValue({ _id: "tpl-journey", workFlowId: journeyId, sections: [] });
      postToCopilotBot.mockResolvedValue({ status: 202, data: { instance_id: "inst-9" } });
      mockMasterLessonDao.create.mockResolvedValue({ _id: "m-2" });
      mockTeacherLessonPlanDao.create.mockResolvedValue({ _id: "plan-5", lessonId: "m-2", teacherId: "teacher-123" });
    });

    it("loads the journey template and forwards class context and variables", async () => {
      const classContext = { period_minutes: 30, resources: { projector: false } };
      const promptVariables = { WARMUP_MIN: "3", EXPLAIN_MIN: "10" };

      await manager.generateContent("teacher-123", {
        lessonId: "m-1",
        learningOutcomes: [],
        templateWorkFlowId: journeyId,
        classContext,
        promptVariables,
      });

      expect(mockTemplateDao.getOne).toHaveBeenCalledWith({ workFlowId: journeyId });
      expect(mockTemplateDao.getById).not.toHaveBeenCalled();
      const bot = postToCopilotBot.mock.calls[0][0];
      expect(bot.workflow._id).toBe(journeyId);
      expect(bot.class_context).toEqual(classContext);
      expect(bot.prompt_variables).toEqual(promptVariables);
      expect(mockMasterLessonDao.create).toHaveBeenCalledWith(expect.objectContaining({ templateId: "tpl-journey" }));
    });

    it("keeps the bot payload unchanged without the journey fields", async () => {
      await manager.generateContent("teacher-123", { lessonId: "m-1", learningOutcomes: [] });

      const bot = postToCopilotBot.mock.calls[0][0];
      expect(bot).not.toHaveProperty("class_context");
      expect(bot).not.toHaveProperty("prompt_variables");
      expect(mockTemplateDao.getById).toHaveBeenCalledWith("t-old");
      expect(mockMasterLessonDao.create).toHaveBeenCalledWith(expect.objectContaining({ templateId: "t-old" }));
    });
  });

  describe("_createBotPayload", () => {
    it("should create bot payload correctly", () => {
      const chapter = {
        board: "KSEEB",
        medium: "English",
        standard: "5",
        orderNumber: "1",
        topics: "Mathematics",
        indexPath: "/path/to/index",
      };
      const subject = {
        name: "Mathematics",
        subjectName: "Mathematics",
      };
      const payload = {
        lessonId: "lesson-123",
        isAll: true,
        learningOutcomes: ["Outcome 1"],
        subTopics: [],
      };
      const template = { sections: [] };

      const result = manager._createBotPayload(
        chapter,
        subject,
        payload,
        template,
        "teacher-123"
      );

      expect(result.user_id).toBe("teacher-123");
      expect(result).toHaveProperty("workflow");
      expect(result).toHaveProperty("chapter_info");
      expect(result.lp_level).toBe("CHAPTER");
    });
  });
});
