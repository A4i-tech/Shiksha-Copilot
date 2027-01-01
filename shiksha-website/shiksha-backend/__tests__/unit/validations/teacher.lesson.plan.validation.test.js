const {
  validateTeacherLessonPlan,
  validateWebhook,
  validateRegenerate,
  generateSchema,
} = require("../../../validations/teacher.lesson.plan.validation");

describe("Teacher Lesson Plan Validation", () => {
  let mockReq;
  let mockRes;
  let mockNext;

  beforeEach(() => {
    mockReq = {
      query: {},
      body: {},
    };
    mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };
    mockNext = jest.fn();
  });

  describe("validateTeacherLessonPlan", () => {
    const validFilterData = {
      type: "teacher",
      teacherId: "teacher123",
      class: 10,
      subject: "Mathematics",
    };

    it("should pass validation with valid filter data", () => {
      mockReq.query = { filter: { ...validFilterData } };

      validateTeacherLessonPlan(mockReq, mockRes, mockNext);

      expect(mockNext).toHaveBeenCalled();
      expect(mockRes.status).not.toHaveBeenCalled();
    });

    it("should pass with minimal filter data", () => {
      mockReq.query = {
        filter: {
          type: "teacher",
        },
      };

      validateTeacherLessonPlan(mockReq, mockRes, mockNext);

      expect(mockNext).toHaveBeenCalled();
      expect(mockRes.status).not.toHaveBeenCalled();
    });

    it("should pass with additional filter fields", () => {
      mockReq.query = {
        filter: {
          type: "teacher",
          teacherId: "teacher123",
          class: 10,
          subject: "Mathematics",
          board: "CBSE",
          medium: "English",
          section: "A",
        },
      };

      validateTeacherLessonPlan(mockReq, mockRes, mockNext);

      expect(mockNext).toHaveBeenCalled();
      expect(mockRes.status).not.toHaveBeenCalled();
    });

    it("should pass when filter is missing", () => {
      mockReq.query = {};

      validateTeacherLessonPlan(mockReq, mockRes, mockNext);

      expect(mockNext).toHaveBeenCalled();
      expect(mockRes.status).not.toHaveBeenCalled();
    });

    it("should fail when type is missing in filter", () => {
      mockReq.query = {
        filter: {
          teacherId: "teacher123",
        },
      };

      validateTeacherLessonPlan(mockReq, mockRes, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(400);
      expect(mockRes.json).toHaveBeenCalledWith({
        success: false,
        data: false,
        message: "Filter 'type' is required",
      });
      expect(mockNext).not.toHaveBeenCalled();
    });

    it("should fail when filter has content but no type", () => {
      mockReq.query = {
        filter: {
          class: 10,
          subject: "Mathematics",
        },
      };

      validateTeacherLessonPlan(mockReq, mockRes, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(400);
      expect(mockNext).not.toHaveBeenCalled();
    });
  });

  describe("validateWebhook and validateRegenerate", () => {
    const run = (validator, body) => {
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
      const next = jest.fn();
      validator({ body }, res, next);
      return { res, next };
    };

    it("rejects a completed webhook without output sections", () => {
      const { res, next } = run(validateWebhook, { instance_id: "i", status: "COMPLETED", output: {} });
      expect(res.status).toHaveBeenCalledWith(400);
      expect(next).not.toHaveBeenCalled();
    });

    it("accepts a completed webhook with sections and a failed webhook with text output", () => {
      expect(run(validateWebhook, { instance_id: "i", status: "completed", output: { sections: [] } }).next).toHaveBeenCalled();
      expect(run(validateWebhook, { instance_id: "i", status: "failed", output: "boom" }).next).toHaveBeenCalled();
    });

    it("rejects regenFeedback with an item that has no feedback string", () => {
      const { res } = run(validateRegenerate, { regenFeedback: [{ type: "Engage" }] });
      expect(res.status).toHaveBeenCalledWith(400);
    });

    it("accepts regenFeedback with empty feedback strings", () => {
      expect(run(validateRegenerate, { regenFeedback: [{ type: "Engage", feedback: "" }] }).next).toHaveBeenCalled();
    });
  });
});

describe("generateSchema", () => {
  const allVariables = {
    WARMUP_MIN: "3",
    EXPLAIN_MIN: "10",
    EXPECTED_ATTENDANCE: "30",
    ACTIVITY_MIN: "10",
    ROOM: "Chalk only.",
    CHECK_MIN: "4",
    WRAPUP_MIN: "3",
  };
  const journeyBody = {
    lessonId: "m-1",
    learningOutcomes: [],
    templateWorkFlowId: "journey-period-plan",
    promptVariables: allVariables,
  };

  it("accepts a plain generate body with no journey fields", () => {
    expect(generateSchema.validate({ lessonId: "m-1", learningOutcomes: [] }).error).toBeUndefined();
  });

  it("accepts a journey body with all seven variables and a class context", () => {
    const body = { ...journeyBody, classContext: { period_minutes: 30, resources: { power: false } } };
    expect(generateSchema.validate(body).error).toBeUndefined();
  });

  it("rejects a journey body that misses a template variable", () => {
    const { ACTIVITY_MIN, ...partial } = allVariables;
    const { error } = generateSchema.validate({ ...journeyBody, promptVariables: partial });
    expect(error.message).toContain("ACTIVITY_MIN");
  });

  it("rejects a template id other than the journey template", () => {
    const { error } = generateSchema.validate({ ...journeyBody, templateWorkFlowId: "other" });
    expect(error).toBeDefined();
  });

  it("rejects a prompt variable value over 500 characters", () => {
    const { error } = generateSchema.validate({ ...journeyBody, promptVariables: { ...allVariables, ROOM: "x".repeat(501) } });
    expect(error.message).toContain("ROOM");
  });

  it("rejects an unknown key inside the class context", () => {
    const { error } = generateSchema.validate({ ...journeyBody, classContext: { period_minutes: 30, bogus: 1 } });
    expect(error.message).toContain("bogus");
  });
});
