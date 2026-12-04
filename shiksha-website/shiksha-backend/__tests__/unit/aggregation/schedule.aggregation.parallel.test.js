const mongoose = require("mongoose");
const { setupTestDB, closeTestDB, resetTestDB } = require("../../setup/db.setup");
const Schedule = require("../../../models/schedule.model");
const scheduleAggregation = require("../../../aggregation/schedule.aggreagtion");

// The real model uses the default mongoose connection, so point it at the memory server.
describe("getParallelSchedules (mongodb-memory-server)", () => {
  const schoolId = new mongoose.Types.ObjectId();
  const teacherA = new mongoose.Types.ObjectId();
  const teacherB = new mongoose.Types.ObjectId();
  const date = "2026-12-02T00:00:00.000Z";

  const insertSchedule = (section, teacherId, fromTime, toTime) =>
    Schedule.create({
      schoolId,
      teacherId,
      class: 8,
      section,
      board: "StateBoard",
      medium: "English",
      scheduleDateTime: [{ date: new Date(date), fromTime, toTime }],
    });

  beforeAll(async () => {
    const connection = await setupTestDB();
    await mongoose.connect(`mongodb://${connection.host}:${connection.port}/parallel-schedules`);
  });

  beforeEach(async () => {
    await resetTestDB();
  });

  afterAll(async () => {
    await closeTestDB();
    await mongoose.disconnect();
  });

  it("resolves a full ISO date request", async () => {
    const result = await scheduleAggregation.getParallelSchedules(
      schoolId.toString(),
      8,
      "StateBoard",
      "English",
      teacherA.toString(),
      [{ date, fromTime: "09:40", toTime: "10:20" }],
      undefined,
      "8B"
    );

    expect(result).toEqual({
      canSchedule: true,
      message: "No conflicts found for scheduling.",
    });
  });

  it("reports no conflict between 8A and 8B at the same time", async () => {
    await insertSchedule("8A", teacherA, "09:40", "10:20");

    const result = await scheduleAggregation.getParallelSchedules(
      schoolId.toString(),
      8,
      "StateBoard",
      "English",
      teacherB.toString(),
      [{ date, fromTime: "09:40", toTime: "10:20" }],
      undefined,
      "8B"
    );

    expect(result).toEqual({
      canSchedule: true,
      message: "No conflicts found for scheduling.",
    });
  });

  it("reports a class conflict for the same section with overlapping time", async () => {
    await insertSchedule("8A", teacherA, "09:40", "10:20");

    const result = await scheduleAggregation.getParallelSchedules(
      schoolId.toString(),
      8,
      "StateBoard",
      "English",
      teacherB.toString(),
      [{ date, fromTime: "10:00", toTime: "10:30" }],
      undefined,
      "8A"
    );

    expect(result).toEqual({
      canSchedule: false,
      message: "A class is scheduled at this time.",
    });
  });

  describe("getMySchedules (mongodb-memory-server)", () => {
    const teacher = new mongoose.Types.ObjectId();

    beforeEach(async () => {
      await Schedule.deleteMany({});
      await mongoose.connection.collection("mastersubjects").deleteMany({});
    });

    const insertMySchedule = (subject) =>
      Schedule.create({
        teacherId: teacher,
        subject,
        board: "StateBoard",
        medium: "English",
        scheduleDateTime: [{ date: new Date("2026-12-01T18:30:00Z"), fromTime: "09:40", toTime: "10:20" }],
      });

    it("returns a schedule stored at 18:30Z for local day 2026-12-02", async () => {
      const created = await insertMySchedule("Maths");

      const result = await scheduleAggregation.getMySchedules(teacher, "2026-12-02");

      expect(result.map((s) => s._id.toString())).toEqual([created._id.toString()]);
    });

    it("returns a schedule whose subject has no master subject", async () => {
      const created = await insertMySchedule("Unlisted");

      const result = await scheduleAggregation.getMySchedules(teacher, "2026-12-02");

      expect(result).toHaveLength(1);
      expect(result[0]._id.toString()).toBe(created._id.toString());
    });

    it("returns one row when two master subjects match", async () => {
      await mongoose.connection
        .collection("mastersubjects")
        .insertMany([
          { subjectName: "Science", name: "Science", sem: 1, boards: ["StateBoard"] },
          { subjectName: "Science", name: "Science", sem: 1, boards: ["StateBoard"] },
        ]);
      await insertMySchedule("Science");

      const result = await scheduleAggregation.getMySchedules(teacher, "2026-12-02");

      expect(result).toHaveLength(1);
      expect(result[0].subjects.subjectName).toBe("Science");
    });

    const insertSlots = (teacherId, ...dates) =>
      Schedule.create({
        teacherId,
        subject: "Maths",
        board: "StateBoard",
        medium: "English",
        scheduleDateTime: dates.map((d) => ({ date: new Date(d), fromTime: "09:40", toTime: "10:20" })),
      });

    it("excludes a slot at 18:30Z of the day before the next local day", async () => {
      await insertSlots(teacher, "2026-12-02T18:30:00Z");

      const result = await scheduleAggregation.getMySchedules(teacher, "2026-12-02");

      expect(result).toHaveLength(0);
    });

    it("does not match when two different slots each fall on one side of the day", async () => {
      await insertSlots(teacher, "2026-12-03T00:00:00Z", "2026-12-01T10:00:00Z");

      const result = await scheduleAggregation.getMySchedules(teacher, "2026-12-02");

      expect(result).toHaveLength(0);
    });

    it("returns only the requested teacher's schedule", async () => {
      const otherTeacher = new mongoose.Types.ObjectId();
      const mine = await insertSlots(teacher, "2026-12-01T18:30:00Z");
      await insertSlots(otherTeacher, "2026-12-01T18:30:00Z");

      const result = await scheduleAggregation.getMySchedules(teacher, "2026-12-02");

      expect(result.map((s) => s._id.toString())).toEqual([mine._id.toString()]);
    });

    it("creates the Schedule indexes in the test DB", async () => {
      await Schedule.createIndexes();

      const names = (await Schedule.collection.indexes()).map((i) => i.name);

      expect(names).toEqual(
        expect.arrayContaining([
          "idx_schedule_teacher_date",
          "idx_schedule_school_class_date",
          "idx_schedule_section_date",
        ])
      );
    });
  });
});
