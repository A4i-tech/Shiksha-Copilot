const LessonPlanTemplate = require("../models/lesson.plan.template.model");

const WORKFLOW_ID = "journey-period-plan";

const SECTIONS = [
  { id: "section_warmup", title: "Warm-up", mode: "gpt", description: "Warm up for ${WARMUP_MIN} minutes. Ask one short question that links to what students already know." },
  { id: "section_explain", title: "Explain", mode: "rag", description: "Explain the main idea for ${EXPLAIN_MIN} minutes. Use clear examples for ${EXPECTED_ATTENDANCE} students." },
  { id: "section_activity", title: "Activity", mode: "rag", description: "One activity for ${ACTIVITY_MIN} minutes for ${EXPECTED_ATTENDANCE} students. Say the grouping (alone, pairs or groups of 3 to 6), materials, steps and what students should say at the end. ${ROOM}" },
  { id: "section_check", title: "Quick check", mode: "rag", description: "Check understanding for ${CHECK_MIN} minutes. Ask each student to answer one question in their own words." },
  { id: "section_wrapup", title: "Wrap-up", mode: "gpt", description: "Wrap up in ${WRAPUP_MIN} minutes. Summarize the key idea and name the next step." },
];

const toSection = (def, index) => ({
  id: def.id,
  title: def.title,
  mode: def.mode,
  description: def.description,
  outputFormat: "plain_text",
  dependencies: index === 0 ? [] : [{ section_id: SECTIONS[index - 1].id }],
});

async function journeyPeriodPlanTemplate() {
  await LessonPlanTemplate.updateOne(
    { workFlowId: WORKFLOW_ID },
    {
      $setOnInsert: {
        name: "Journey period plan",
        type: "lesson_plan",
        model: "period",
        isActive: false,
        status: "created",
        boards: ["BSE-TG"],
        mediums: ["english", "telugu"],
        sections: SECTIONS.map(toSection),
      },
    },
    { upsert: true }
  );
}

module.exports = journeyPeriodPlanTemplate;
