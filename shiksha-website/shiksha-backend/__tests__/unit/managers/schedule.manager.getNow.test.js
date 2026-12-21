const mongoose = require("mongoose");
const { setupTestDB, closeTestDB } = require("../../setup/db.setup");
const User = require("../../../models/user.model");
const Schedule = require("../../../models/schedule.model");
const ScheduleManager = require("../../../managers/schedule.manager");

const DAY = "2026-12-02";
const schoolId = new mongoose.Types.ObjectId();
const roleId = new mongoose.Types.ObjectId();
const slot = { dayOfWeek: 3, period: 1, fromTime: "10:00", toTime: "11:00", class: 5, section: "A", subject: "Maths" };
const atIst = (hhmm) => new Date(`${DAY}T${hhmm}:00+05:30`).toISOString();

let phoneSeq = 0;
const makeTeacher = (timetable = []) =>
  User.create({
    identity: { name: "Teacher", phone: `90000${String(++phoneSeq).padStart(5, "0")}` },
    roles: [{ role: roleId, dep: schoolId }],
    profiles: {
      teacher: {
        classes: [{ board: "StateBoard", class: 5, medium: "English", subject: "Maths", name: "Maths", sem: 1, section: "A" }],
        timetable,
      },
    },
  });

const asRequestUser = (doc) => ({ _id: doc._id, roles: [{ role: { scopeType: "SCHOOL" }, dep: schoolId }] });

describe("ScheduleManager.getNow (mongodb-memory-server)", () => {
  let previousDevtools;

  beforeAll(async () => {
    const connection = await setupTestDB();
    await mongoose.connect(`mongodb://${connection.host}:${connection.port}/schedule-now`);
    previousDevtools = process.env.SHIKSHA_DEVTOOLS;
    process.env.SHIKSHA_DEVTOOLS = "true";
  });

  beforeEach(async () => {
    await User.deleteMany({});
    await Schedule.deleteMany({});
  });

  afterAll(async () => {
    process.env.SHIKSHA_DEVTOOLS = previousDevtools;
    await closeTestDB();
    await mongoose.disconnect();
  });

  const getNow = async (doc, hhmm) => {
    const manager = new ScheduleManager();
    const res = await manager.getNow(asRequestUser(doc), atIst(hhmm));
    return res.data;
  };

  it("reports inClass from the teacher timetable inside the slot", async () => {
    const doc = await makeTeacher([slot]);
    expect(await getNow(doc, "10:30")).toMatchObject({ inClass: true, source: "timetable", until: "11:00" });
  });

  it("reports inClass false before the slot starts", async () => {
    const doc = await makeTeacher([slot]);
    expect(await getNow(doc, "09:59")).toMatchObject({ inClass: false, source: "timetable" });
  });

  it("reports inClass false at the slot end minute", async () => {
    const doc = await makeTeacher([slot]);
    expect(await getNow(doc, "11:00")).toMatchObject({ inClass: false, source: "timetable" });
  });

  it("reports inClass true at the slot start minute", async () => {
    const doc = await makeTeacher([slot]);
    expect(await getNow(doc, "10:00")).toMatchObject({ inClass: true, source: "timetable" });
  });

  it("reports inClass false after the slot ends", async () => {
    const doc = await makeTeacher([slot]);
    expect(await getNow(doc, "12:00")).toMatchObject({ inClass: false, source: "timetable" });
  });

  it("falls back to a dated schedule entry when the teacher has no timetable", async () => {
    const doc = await makeTeacher();
    await Schedule.create({
      teacherId: doc._id,
      schoolId,
      class: 5,
      section: "A",
      subject: "Maths",
      board: "StateBoard",
      medium: "English",
      scheduleDateTime: [{ date: new Date(`${DAY}T12:00:00+05:30`), fromTime: "10:00", toTime: "11:00" }],
    });
    expect(await getNow(doc, "10:30")).toMatchObject({ inClass: true, source: "schedule", until: "11:00" });
  });

  it("reports source none when the teacher has no timetable and no schedule", async () => {
    const doc = await makeTeacher();
    expect(await getNow(doc, "10:30")).toMatchObject({ inClass: false, source: "none" });
  });

  it("returns inClass false with source none for a user without a teacher profile", async () => {
    const doc = await User.create({
      identity: { name: "NoTeacher", phone: "90009999" },
      roles: [{ role: roleId, dep: schoolId }],
      profiles: {},
    });
    expect(await getNow(doc, "10:30")).toMatchObject({ inClass: false, source: "none" });
  });

  it("ignores ?now when SHIKSHA_DEVTOOLS is unset and uses the real clock", async () => {
    const doc = await makeTeacher([slot]);
    const previous = process.env.SHIKSHA_DEVTOOLS;
    delete process.env.SHIKSHA_DEVTOOLS;
    const RealDate = Date;
    const offset = new RealDate(atIst("08:00")).getTime() - RealDate.now();
    global.Date = class extends RealDate {
      constructor(...args) {
        args.length ? super(...args) : super(RealDate.now() + offset);
      }
      static now() {
        return RealDate.now() + offset;
      }
    };
    try {
      const res = await new ScheduleManager().getNow(asRequestUser(doc), atIst("10:30"));
      expect(res.data).toMatchObject({ inClass: false, source: "timetable" });
    } finally {
      global.Date = RealDate;
      process.env.SHIKSHA_DEVTOOLS = previous;
    }
  });
});
