const Schedule = require("../../../models/schedule.model");
const scheduleAggregation = require("../../../aggregation/schedule.aggreagtion");

jest.mock("../../../models/schedule.model");

describe("ScheduleAggregation", () => {
  let logSpy;

  beforeEach(() => {
    jest.clearAllMocks();
    logSpy = jest.spyOn(console, "log").mockImplementation(() => {});
  });

  afterEach(() => {
    logSpy.mockRestore();
  });

  it("rejects when the conflict query fails", async () => {
    Schedule.aggregate = jest.fn().mockRejectedValue(new Error("aggregate failed"));

    await expect(
      scheduleAggregation.getParallelSchedules(
        "507f1f77bcf86cd799439011",
        "9",
        "CBSE",
        "English",
        "507f1f77bcf86cd799439012",
        [{ date: "2026-01-25", fromTime: "09:00", toTime: "10:00" }]
      )
    ).rejects.toThrow("aggregate failed");
  });
});
