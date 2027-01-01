const ScheduleManager = require("../../../managers/schedule.manager");
const ScheduleDao = require("../../../dao/schedule.dao");
const overlap = require("../../../helper/overlap");

jest.mock("../../../dao/schedule.dao");
jest.mock("../../../helper/overlap");

const request = (scheduleDateTime) => ({
  user: { _id: "teacher-1", roles: [{ role: { scopeType: "SCHOOL" }, dep: "school-1" }] },
  body: { teacherId: "other-teacher", schoolId: "other-school", scheduleDateTime, class: 5, board: "board", medium: "English" },
});

describe("ScheduleManager.create", () => {
  let manager;
  let dao;

  beforeEach(() => {
    jest.clearAllMocks();
    dao = { create: jest.fn().mockResolvedValue({ _id: "schedule-1" }), getParallelSchedules: jest.fn().mockResolvedValue({ canSchedule: true }) };
    ScheduleDao.mockImplementation(() => dao);
    overlap.mockReturnValue(false);
    manager = new ScheduleManager();
  });

  it("uses the authenticated teacher and role dependency", async () => {
    const req = request([{ date: "2024-01-01", fromTime: "09:00", toTime: "10:00" }]);
    await manager.create(req);
    expect(dao.create).toHaveBeenCalledWith({ ...req.body, teacherId: "teacher-1", schoolId: "school-1" });
  });

  it("rejects overlapping entries", async () => {
    overlap.mockReturnValue(true);
    await expect(manager.create(request([]))).resolves.toMatchObject({ success: false, message: "Overlap in entries" });
    expect(dao.create).not.toHaveBeenCalled();
  });

  it("rejects duplicate time slots", async () => {
    const slot = { date: "2024-01-01", fromTime: "09:00", toTime: "10:00" };
    await expect(manager.create(request([slot, slot]))).resolves.toMatchObject({ success: false, message: "Duplicate time slot detected" });
  });

  it("accepts a full ISO date input", async () => {
    const result = await manager.create(request([{ date: "2026-12-02T00:00:00.000Z", fromTime: "09:40", toTime: "10:20" }]));
    expect(result).toBeDefined();
    expect(result.success).toBe(true);
  });

  it("saves the same time for different sections", async () => {
    const slot = [{ date: "2026-12-02", fromTime: "09:40", toTime: "10:20" }];
    const first = request(slot);
    first.body.section = "8A";
    const second = request(slot);
    second.body.section = "8B";
    await expect(manager.create(first)).resolves.toMatchObject({ success: true });
    await expect(manager.create(second)).resolves.toMatchObject({ success: true });
    expect(dao.getParallelSchedules).toHaveBeenNthCalledWith(2, "school-1", 5, "board", "English", "teacher-1", slot, undefined, "8B");
    expect(dao.create).toHaveBeenCalledTimes(2);
  });

  it("reports a conflict for the same section at an overlapping time", async () => {
    dao.getParallelSchedules.mockResolvedValueOnce({ canSchedule: false, message: "A class is scheduled at this time." });
    const req = request([{ date: "2026-12-02", fromTime: "09:40", toTime: "10:20" }]);
    req.body.section = "8A";
    await expect(manager.create(req)).resolves.toMatchObject({ success: false, message: "parallel schedules exist" });
    expect(dao.create).not.toHaveBeenCalled();
  });
});
