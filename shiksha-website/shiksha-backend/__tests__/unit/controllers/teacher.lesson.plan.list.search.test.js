// End-to-end list tests: real controller -> manager -> DAO -> aggregation on an in-memory MongoDB.
// Regression for search returning 0 results whenever any filter is sent with it (A4i-tech/.github#711).
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");
const TeacherLessonPlanController = require("../../../controllers/teacher.lesson.plan.controller");

const { ObjectId } = mongoose.Types;
const id = () => new ObjectId();

const teacherId = id();
const otherTeacherId = id();
const science = id(), maths = id();
const motionChapter = id(), lightChapter = id(), fractionsChapter = id();
const motionLesson = id(), mirrorsLesson = id(), fractionsLesson = id(), motionResource = id();

// Teacher's plans. "generated draft" = isGenerated true and not completed: hidden when isGenerated=false.
const plans = {
  motionPlan: { lessonId: motionLesson, isLesson: true, isCompleted: true, isGenerated: false, date: "2026-11-10" },
  mirrorsPlan: { lessonId: mirrorsLesson, isLesson: true, isCompleted: true, isGenerated: false, date: "2026-11-12" },
  fractionsDraft: { lessonId: fractionsLesson, isLesson: true, isCompleted: false, isGenerated: false, date: "2026-10-05" },
  motionResourcePlan: { resourceId: motionResource, isLesson: false, isCompleted: true, isGenerated: false, date: "2026-11-15" },
  motionGeneratedDraft: { lessonId: motionLesson, isLesson: true, isCompleted: false, isGenerated: true, date: "2026-11-20" },
};
const planIds = Object.fromEntries(Object.keys(plans).map((name) => [name, id()]));

let server;

beforeAll(async () => {
  server = await MongoMemoryServer.create();
  await mongoose.connect(server.getUri());
  const db = mongoose.connection.db;
  await db.collection("mastersubjects").insertMany([
    { _id: science, name: "Science", sem: 1 },
    { _id: maths, name: "Mathematics", sem: 1 },
  ]);
  await db.collection("chapters").insertMany([
    { _id: motionChapter, subjectId: science, topics: "Motion and Force", subTopics: ["Speed"], board: "CBSE", medium: "english", orderNumber: 1 },
    { _id: lightChapter, subjectId: science, topics: "Light Reflection", subTopics: ["Mirrors"], board: "CBSE", medium: "english", orderNumber: 2 },
    { _id: fractionsChapter, subjectId: maths, topics: "Fractions", subTopics: ["Halves"], board: "State", medium: "kannada", orderNumber: 3 },
  ]);
  await db.collection("masterlessons").insertMany([
    { _id: motionLesson, name: "Motion basics", chapterId: motionChapter, class: 6, subject: "science" },
    { _id: mirrorsLesson, name: "Plane mirrors", chapterId: lightChapter, class: 7, subject: "science" },
    { _id: fractionsLesson, name: "Fraction fun", chapterId: fractionsChapter, class: 6, subject: "mathematics" },
  ]);
  await db.collection("masterresources").insertMany([
    { _id: motionResource, lessonName: "Motion activities", chapterId: motionChapter, class: 6, subject: "science" },
  ]);
  const at = (date) => new Date(`${date}T10:00:00Z`);
  await db.collection("teacherlessonplans").insertMany([
    ...Object.entries(plans).map(([name, { date, ...plan }]) => ({
      _id: planIds[name], teacherId, ...plan, createdAt: at(date), updatedAt: at(date),
    })),
    // Same lesson, other teacher: must never appear.
    { _id: id(), teacherId: otherTeacherId, lessonId: motionLesson, isLesson: true, isCompleted: true, isGenerated: false, createdAt: at("2026-11-11"), updatedAt: at("2026-11-11") },
  ]);
});

afterAll(async () => {
  await mongoose.disconnect();
  await server.stop();
});

async function list(query) {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() };
  await new TeacherLessonPlanController().getByTeacherAndPagination({ query, user: { _id: String(teacherId) } }, res);
  expect(res.status).toHaveBeenCalledWith(200);
  return res.json.mock.calls[0][0].data.map((item) => String(item._id));
}

const ids = (...names) => names.map((name) => String(planIds[name]));
// The filters the content-generation page always sends.
const pageFilters = { type: "all", createdMonth: "11", isGenerated: "false" };

describe("GET /teacher-lesson-plan/list search and filters", () => {
  it("search without filters matches lesson name, resource name and chapter topic", async () => {
    expect((await list({ search: "motion" })).sort()).toEqual(ids("motionPlan", "motionResourcePlan", "motionGeneratedDraft").sort());
  });

  it("filters without search", async () => {
    expect((await list({ filter: pageFilters })).sort()).toEqual(ids("motionPlan", "mirrorsPlan", "motionResourcePlan").sort());
  });

  it("search combined with the page's filters returns the matching plans (was 0)", async () => {
    expect((await list({ search: "motion", filter: pageFilters })).sort()).toEqual(ids("motionPlan", "motionResourcePlan").sort());
  });

  it("search with multiple combined filters", async () => {
    const filter = { type: "lesson", class: "6", board: "CBSE", medium: "english", isGenerated: "false" };
    expect(await list({ search: "motion", filter })).toEqual(ids("motionPlan"));
    expect(await list({ search: "motion", filter: { ...filter, class: "7" } })).toEqual([]);
    expect(await list({ search: "mirror", filter: { ...filter, class: "7" } })).toEqual(ids("mirrorsPlan"));
  });

  it("isGenerated=false keeps its $or rule: generated drafts stay hidden with and without search", async () => {
    const withoutSearch = await list({ filter: { isGenerated: "false" } });
    expect(withoutSearch).toContain(String(planIds.motionPlan));
    expect(withoutSearch).not.toContain(String(planIds.motionGeneratedDraft));
    const withSearch = await list({ search: "motion", filter: { isGenerated: "false" } });
    expect(withSearch).toContain(String(planIds.motionPlan));
    expect(withSearch).not.toContain(String(planIds.motionGeneratedDraft));
  });

  it("search $or and the isGenerated $and/$or rules apply together", async () => {
    expect(await list({ search: "motion", filter: { isGenerated: "true" } })).toEqual(ids("motionGeneratedDraft"));
    expect(await list({ search: "fraction", filter: { isGenerated: "true" } })).toEqual([]);
    expect((await list({ search: "motion", filter: { type: "all", isGenerated: "false" } })).sort()).toEqual(ids("motionPlan", "motionResourcePlan").sort());
  });

  it("empty search and missing filters return all of the teacher's plans", async () => {
    const all = Object.values(planIds).map(String).sort();
    expect((await list({})).sort()).toEqual(all);
    expect((await list({ search: "" })).sort()).toEqual(all);
    expect((await list({ search: "", filter: { type: "all" } })).sort()).toEqual(all);
  });

  it("returns nothing for an unmatched term and never another teacher's plan", async () => {
    expect(await list({ search: "photosynthesis", filter: pageFilters })).toEqual([]);
    const own = Object.values(planIds).map(String);
    for (const resultId of await list({ search: "motion" })) expect(own).toContain(resultId);
  });

  it("pagination and sorting still apply with search and filters", async () => {
    const query = { search: "motion", filter: { type: "lesson" }, limit: "1", sortBy: "createdAt", sortOrder: "asc" };
    expect(await list({ ...query, page: "1" })).toEqual(ids("motionPlan"));
    expect(await list({ ...query, page: "2" })).toEqual(ids("motionGeneratedDraft"));
    expect(await list({ ...query, page: "3" })).toEqual([]);
    expect(await list({ ...query, sortOrder: "desc", page: "1" })).toEqual(ids("motionGeneratedDraft"));
  });

  it("ignores a client-supplied filter[searchFilter] so it cannot inject query operators", async () => {
    const filter = { type: "all", searchFilter: { isCompleted: true } };
    expect((await list({ filter })).sort()).toEqual(Object.values(planIds).map(String).sort());
  });
});
