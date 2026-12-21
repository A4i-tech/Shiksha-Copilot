const { buildSearchText, escapeRegex, snippetFor } = require("../../../helper/saved.item.search");

describe("search text", () => {
  it("holds both languages, lower case, NFC", () => {
    const t = buildSearchText({
      title: "Sort the PICTURE cards", chapterTitle: "Force and Pressure", subtype: "pairs",
      blocks: [{ type: "paragraph", text: { en: "A sharp KNIFE cuts", te: "కత్తి" } }, { type: "steps", label: { en: "Do" }, items: [{ en: "Step", te: "దశ" }] }],
    });
    for (const w of ["sort the picture cards", "force and pressure", "pairs", "a sharp knife cuts", "కత్తి", "దశ"]) expect(t).toContain(w);
    expect(t).toBe(t.toLowerCase());
  });
  it("includes an upload's file name", () => expect(buildSearchText({ title: "t", upload: { originalName: "Map.JPG" } })).toContain("map.jpg"));
  it("escapes regex characters so a search cannot be a pattern", () => {
    expect(new RegExp(escapeRegex("a.b(c)*")).test("a.b(c)*")).toBe(true);
    expect(new RegExp(escapeRegex(".*")).test("anything")).toBe(false);
  });
  it("makes a snippet around the hit", () => {
    expect(snippetFor("a sharp knife cuts better than a blunt one", "knife")).toContain("knife");
    expect(snippetFor("abc", "zzz")).toBe("");
  });
});
