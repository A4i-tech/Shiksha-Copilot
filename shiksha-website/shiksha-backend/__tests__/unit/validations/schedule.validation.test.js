const {
  validateScheduleCreate,
  validateScheduleUpdate,
  validateMySchedulesQuery,
} = require("../../../validations/schedule.validation");

describe("Schedule Validation", () => {
  let mockReq;
  let mockRes;
  let mockNext;

  beforeEach(() => {
    mockReq = {
      body: {},
    };
    mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };
    mockNext = jest.fn();
  });

  const validScheduleData = {
    teacherId: "teacher123",
    subject: "Mathematics",
    scheduleType: "weekly",
    class: 10,
    board: "CBSE",
    medium: "English",
    lessonId: "65a1b2c3d4e5f60718293a4b",
    scheduleDateTime: [
      {
        date: "2026-01-25",
        fromTime: "09:00",
        toTime: "10:00",
      },
    ],
  };

  describe("validateScheduleCreate", () => {
    it("should pass validation with valid schedule data", () => {
      mockReq.body = { ...validScheduleData };

      validateScheduleCreate(mockReq, mockRes, mockNext);

      expect(mockNext).toHaveBeenCalled();
      expect(mockRes.status).not.toHaveBeenCalled();
    });

    it("should pass with optional fields", () => {
      mockReq.body = {
        ...validScheduleData,
        section: "A",
        topic: "Algebra",
        schoolId: "school123",
        subTopic: "Linear Equations",
        otherClass: "",
      };

      validateScheduleCreate(mockReq, mockRes, mockNext);

      expect(mockNext).toHaveBeenCalled();
      expect(mockRes.status).not.toHaveBeenCalled();
    });

    it("should accept when teacherId is missing", () => {
      const { teacherId, ...dataWithoutTeacherId } = validScheduleData;
      mockReq.body = dataWithoutTeacherId;

      validateScheduleCreate(mockReq, mockRes, mockNext);

      expect(mockNext).toHaveBeenCalled();
      expect(mockRes.status).not.toHaveBeenCalled();
    });

    it("should fail when subject is missing", () => {
      const { subject, ...dataWithoutSubject } = validScheduleData;
      mockReq.body = dataWithoutSubject;

      validateScheduleCreate(mockReq, mockRes, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(400);
      expect(mockNext).not.toHaveBeenCalled();
    });

    it("should fail when scheduleType is missing", () => {
      const { scheduleType, ...dataWithoutType } = validScheduleData;
      mockReq.body = dataWithoutType;

      validateScheduleCreate(mockReq, mockRes, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(400);
      expect(mockNext).not.toHaveBeenCalled();
    });

    it("should fail when class is missing", () => {
      const { class: className, ...dataWithoutClass } = validScheduleData;
      mockReq.body = dataWithoutClass;

      validateScheduleCreate(mockReq, mockRes, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(400);
      expect(mockNext).not.toHaveBeenCalled();
    });

    it("should fail when board is missing", () => {
      const { board, ...dataWithoutBoard } = validScheduleData;
      mockReq.body = dataWithoutBoard;

      validateScheduleCreate(mockReq, mockRes, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(400);
      expect(mockNext).not.toHaveBeenCalled();
    });

    it("should fail when medium is missing", () => {
      const { medium, ...dataWithoutMedium } = validScheduleData;
      mockReq.body = dataWithoutMedium;

      validateScheduleCreate(mockReq, mockRes, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(400);
      expect(mockNext).not.toHaveBeenCalled();
    });

    it("should accept when lessonId is missing", () => {
      const { lessonId, ...dataWithoutLessonId } = validScheduleData;
      mockReq.body = dataWithoutLessonId;

      validateScheduleCreate(mockReq, mockRes, mockNext);

      expect(mockNext).toHaveBeenCalled();
      expect(mockRes.status).not.toHaveBeenCalled();
    });

    it("should fail when scheduleDateTime is missing", () => {
      const { scheduleDateTime, ...dataWithoutScheduleDateTime } =
        validScheduleData;
      mockReq.body = dataWithoutScheduleDateTime;

      validateScheduleCreate(mockReq, mockRes, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(400);
      expect(mockNext).not.toHaveBeenCalled();
    });

    it("should fail when scheduleDateTime is not an array", () => {
      mockReq.body = {
        ...validScheduleData,
        scheduleDateTime: "not an array",
      };

      validateScheduleCreate(mockReq, mockRes, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(400);
      expect(mockNext).not.toHaveBeenCalled();
    });

    it("keeps the slot date as a yyyy-mm-dd string", () => {
      mockReq.body = { ...validScheduleData };

      validateScheduleCreate(mockReq, mockRes, mockNext);

      expect(mockNext).toHaveBeenCalled();
      expect(mockReq.body.scheduleDateTime[0].date).toBe("2026-01-25");
    });

    it.each([
      ["full ISO date", [{ date: "2026-01-25T00:00:00.000Z", fromTime: "09:00", toTime: "10:00" }]],
      ["impossible calendar day", [{ date: "2026-02-31", fromTime: "09:00", toTime: "10:00" }]],
      ["non-leap 29 February", [{ date: "2025-02-29", fromTime: "09:00", toTime: "10:00" }]],
      ["month 13", [{ date: "2026-13-01", fromTime: "09:00", toTime: "10:00" }]],
      ["no slots", []],
    ])("should fail with %s", (_, scheduleDateTime) => {
      mockReq.body = { ...validScheduleData, scheduleDateTime };

      validateScheduleCreate(mockReq, mockRes, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(400);
      expect(mockNext).not.toHaveBeenCalled();
    });

    it("should accept 29 February in a leap year", () => {
      mockReq.body = {
        ...validScheduleData,
        scheduleDateTime: [{ date: "2024-02-29", fromTime: "09:00", toTime: "10:00" }],
      };

      validateScheduleCreate(mockReq, mockRes, mockNext);

      expect(mockNext).toHaveBeenCalled();
      expect(mockRes.status).not.toHaveBeenCalled();
    });

    it.each([
      ["date", { fromTime: "09:00", toTime: "10:00" }],
      ["fromTime", { date: "2026-01-25", toTime: "10:00" }],
      ["toTime", { date: "2026-01-25", fromTime: "09:00" }],
    ])("should fail when slot %s is missing", (_, slot) => {
      mockReq.body = { ...validScheduleData, scheduleDateTime: [slot] };

      validateScheduleCreate(mockReq, mockRes, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(400);
      expect(mockNext).not.toHaveBeenCalled();
    });

    it.each([
      ["single-digit hour", "9:00", "10:00"],
      ["short minute", "09:0", "10:00"],
      ["missing colon", "0900", "10:00"],
      ["seconds included", "09:00:00", "10:00"],
      ["bad toTime", "09:00", "10:0"],
    ])("should fail with %s time format", (_, fromTime, toTime) => {
      mockReq.body = {
        ...validScheduleData,
        scheduleDateTime: [{ date: "2026-01-25", fromTime, toTime }],
      };

      validateScheduleCreate(mockReq, mockRes, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(400);
      expect(mockNext).not.toHaveBeenCalled();
    });

    it("should accept 24:00 as toTime", () => {
      mockReq.body = {
        ...validScheduleData,
        scheduleDateTime: [{ date: "2026-01-25", fromTime: "23:00", toTime: "24:00" }],
      };

      validateScheduleCreate(mockReq, mockRes, mockNext);

      expect(mockNext).toHaveBeenCalled();
      expect(mockRes.status).not.toHaveBeenCalled();
    });
  });

  describe("validateScheduleUpdate", () => {
    it("should pass validation with valid update data", () => {
      mockReq.body = {
        ...validScheduleData,
        _id: "507f1f77bcf86cd799439011",
      };

      validateScheduleUpdate(mockReq, mockRes, mockNext);

      expect(mockNext).toHaveBeenCalled();
      expect(mockRes.status).not.toHaveBeenCalled();
    });

    it("should fail when _id is missing", () => {
      mockReq.body = { ...validScheduleData };

      validateScheduleUpdate(mockReq, mockRes, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(400);
      expect(mockRes.json).toHaveBeenCalledWith({
        success: false,
        data: false,
        error: expect.arrayContaining([expect.stringContaining("_id")]),
      });
      expect(mockNext).not.toHaveBeenCalled();
    });

    it("should fail when required fields are missing", () => {
      mockReq.body = {
        _id: "507f1f77bcf86cd799439011",
      };

      validateScheduleUpdate(mockReq, mockRes, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(400);
      expect(mockNext).not.toHaveBeenCalled();
    });
  });

  describe("validateMySchedulesQuery", () => {
    it("rejects an impossible date with a clear message", () => {
      mockReq.query = { date: "2026-13-45" };

      validateMySchedulesQuery(mockReq, mockRes, mockNext);

      expect(mockRes.status).toHaveBeenCalledWith(400);
      expect(mockRes.json.mock.calls[0][0].error).toEqual(["Date must be a real calendar date in YYYY-MM-DD format."]);
      expect(mockNext).not.toHaveBeenCalled();
    });

    it("accepts a real date and a missing date", () => {
      mockReq.query = { date: "2026-12-02" };
      validateMySchedulesQuery(mockReq, mockRes, mockNext);
      mockReq.query = {};
      validateMySchedulesQuery(mockReq, mockRes, mockNext);

      expect(mockNext).toHaveBeenCalledTimes(2);
    });
  });
});
