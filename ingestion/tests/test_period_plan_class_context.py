from conftest import ROOT, graph, payload, run_plan, section

import period_plan_steps as steps

GOLDEN = (ROOT / "tests" / "golden_synthesis_no_context.txt").read_text(
    encoding="utf-8"
)


def synthesis(raw, sid="a", deps=None, mode="gpt"):
    inp = steps.LessonPlanGenerationInput.model_validate(raw)
    sec = next(s for s in inp.workflow.sections if s.id == sid)
    return graph()._synthesis(inp, sec, deps or {}, mode)


def test_no_class_context_keeps_todays_synthesis():
    assert synthesis(payload([section("a")])) == GOLDEN


def test_class_context_block_holds_every_known_value(conn):
    raw = payload(
        [section("a")],
        class_context={
            "period_minutes": 45,
            "class_size": 40,
            "expected_attendance": 36,
            "resources": {"projector": True, "power": False},
            "weather": "rain",
            "language": "te",
            "section_minutes": {"a": 15},
            "record_summary": "They finished the intro.",
        },
    )
    run_plan(graph(conn), raw)
    text = conn.llm.prompts[0]
    assert "=== CLASS CONTEXT (follow strictly) ===" in text
    assert (
        "This plan is for ONE period of 45 minutes. "
        "This section must take 15 minutes." in text
    )
    assert (
        "Class of about 40 students; about 36 expected today. "
        "Plan for the expected number." in text
    )
    assert (
        "Room: has a projector. No reliable power: do not use anything "
        "that needs power." in text
    )
    assert "It is raining: keep every activity indoors." in text
    assert "Write in Telugu with technical terms in English in brackets." in text
    assert (
        "What happened in this class so far (class-level notes from the "
        "teacher's record): They finished the intro." in text
    )
    assert (
        "Start with a two-line recap of what the class already did, "
        "then move on. Do not restart the topic." in text
    )


def test_section_minutes_come_from_the_section_id():
    raw = payload(
        [section("a"), section("b")],
        class_context={"section_minutes": {"a": 10, "b": 20}},
    )
    a = synthesis(raw, "a")
    b = synthesis(raw, "b")
    assert "This section must take 10 minutes." in a
    assert "This section must take 20 minutes." in b
    assert "This section must take 20 minutes." not in a


def test_record_summary_is_kept_verbatim_even_when_long(conn):
    note = (
        "The class revised fractions and then practised word problems on "
        "the board. "
    ) * 3
    conn.llm.reply = lambda prompt, kw: "SUMMARY"
    run_plan(
        graph(conn),
        payload([section("a")], class_context={"record_summary": note}),
    )
    assert note in conn.llm.prompts[0]
    assert not any("Provide a structured summary" in p for p in conn.llm.prompts)


def test_class_context_template_variables_are_filled(conn):
    raw = payload(
        [
            {
                **section("a"),
                "description": "One activity for ${ACTIVITY_MIN} minutes.",
            }
        ],
        prompt_variables={"ACTIVITY_MIN": "15"},
        class_context={"section_minutes": {"a": 15}},
    )
    run_plan(graph(conn), raw)
    assert "One activity for 15 minutes." in conn.llm.prompts[0]


def test_a_missing_class_context_variable_still_fails(conn):
    raw = payload(
        [
            {
                **section("a"),
                "description": "One activity for ${ACTIVITY_MIN} minutes.",
            }
        ],
        class_context={"section_minutes": {"a": 15}},
    )
    result = run_plan(graph(conn), raw)
    assert result.status == steps.PlanStatus.FAILED
    assert "ACTIVITY_MIN" in result.error


def test_unknown_class_context_lines_are_omitted():
    text = synthesis(
        payload([section("a")], class_context={"weather": "normal"})
    )
    assert "=== CLASS CONTEXT (follow strictly) ===" in text
    assert "Class of" not in text
    assert "raining" not in text
    assert "What happened" not in text
    assert "This section must take" not in text
    assert "Room: chalk and board only." in text
    assert "Write in English." in text
