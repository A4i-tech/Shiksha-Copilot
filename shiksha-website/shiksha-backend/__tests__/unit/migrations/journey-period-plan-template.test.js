const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");
const journeyPeriodPlanTemplate = require("../../../migrations/journey-period-plan-template");
const LessonPlanTemplate = require("../../../models/lesson.plan.template.model");

let server;

beforeAll(async () => {
  server = await MongoMemoryServer.create();
  await mongoose.connect(server.getUri());
});
afterAll(async () => {
  await mongoose.disconnect();
  await server.stop();
});
beforeEach(() => LessonPlanTemplate.deleteMany({}));

describe("journeyPeriodPlanTemplate", () => {
  it("leaves one draft template with five ordered sections after two runs", async () => {
    await journeyPeriodPlanTemplate();
    await journeyPeriodPlanTemplate();

    const templates = await LessonPlanTemplate.find({ workFlowId: "journey-period-plan" }).lean();
    expect(templates).toHaveLength(1);
    expect(templates[0]).toMatchObject({
      name: "Journey period plan",
      type: "lesson_plan",
      model: "period",
      isActive: false,
      status: "created",
      boards: ["BSE-TG"],
      mediums: ["english", "telugu"],
    });
    expect(templates[0].sections.map((section) => section.id)).toEqual([
      "section_warmup",
      "section_explain",
      "section_activity",
      "section_check",
      "section_wrapup",
    ]);
    expect(templates[0].sections.map((section) => section.mode)).toEqual(["gpt", "rag", "rag", "rag", "gpt"]);
    expect(templates[0].sections.map((section) => section.title)).toEqual([
      "Warm-up",
      "Explain",
      "Activity",
      "Quick check",
      "Wrap-up",
    ]);
  });

  it("keeps admin edits on later runs", async () => {
    await journeyPeriodPlanTemplate();
    await LessonPlanTemplate.updateOne({ workFlowId: "journey-period-plan" }, { $set: { isActive: true, name: "Edited" } });

    await journeyPeriodPlanTemplate();

    const after = await LessonPlanTemplate.findOne({ workFlowId: "journey-period-plan" }).lean();
    expect(after).toMatchObject({ isActive: true, name: "Edited" });
  });

  it("leaves existing templates unchanged", async () => {
    const existing = await LessonPlanTemplate.create({ name: "Existing", workFlowId: "existing", model: "5E", status: "created" });

    await journeyPeriodPlanTemplate();

    const after = await LessonPlanTemplate.findById(existing._id).lean();
    expect(after).toMatchObject({ name: "Existing", workFlowId: "existing", model: "5E", status: "created" });
  });
});
