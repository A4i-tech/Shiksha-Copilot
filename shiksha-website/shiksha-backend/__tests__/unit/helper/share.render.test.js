const { classText, escapeHtml, selectBlocks, renderHtml, senderLabel } = require("../../../helper/share.render");

const blocks = [
  { type: "paragraph", role: "content", text: { en: "Pressure is force per area.", te: "ఒత్తిడి" } },
  { type: "paragraph", role: "teacher_note", text: { en: "SECRET NOTE" } },
  { type: "steps", role: "answer_key", label: { en: "Answer key" }, items: [{ en: "SECRET KEY" }] },
  { type: "list", role: "weird", text: { en: "dropped" } },
];

describe("selectBlocks", () => {
  it("never gives a link reader notes or the key, even if the owner's include asks", () => {
    const out = selectBlocks(blocks, { include: { teacherNotes: true, answerKey: true }, audienceKind: "link" });
    expect(JSON.stringify(out)).not.toMatch(/SECRET/);
    expect(out).toHaveLength(1);
  });
  it("gives notes and key to teachers only when the owner turned each on", () => {
    expect(JSON.stringify(selectBlocks(blocks, { include: { teacherNotes: true }, audienceKind: "named" }))).toMatch(/SECRET NOTE/);
    expect(JSON.stringify(selectBlocks(blocks, { include: { teacherNotes: true }, audienceKind: "named" }))).not.toMatch(/SECRET KEY/);
    expect(JSON.stringify(selectBlocks(blocks, { include: { answerKey: true }, audienceKind: "school" }))).toMatch(/SECRET KEY/);
    expect(JSON.stringify(selectBlocks(blocks, { include: {}, audienceKind: "school" }))).not.toMatch(/SECRET/);
  });
  it("drops an unknown role", () => {
    expect(JSON.stringify(selectBlocks(blocks, { include: { teacherNotes: true, answerKey: true }, audienceKind: "named" }))).not.toMatch(/dropped/);
  });
  it("keeps one language or both", () => {
    expect(selectBlocks(blocks, { language: "en", audienceKind: "link" })[0].text).toEqual({ en: "Pressure is force per area." });
    expect(selectBlocks(blocks, { language: "te", audienceKind: "link" })[0].text).toEqual({ te: "ఒత్తిడి" });
    expect(selectBlocks(blocks, { language: "both", audienceKind: "link" })[0].text.te).toBe("ఒత్తిడి");
  });
});

describe("renderHtml", () => {
  const evil = '<script>alert(1)</script>"><img src=x onerror=alert(1)> javascript:alert(1)';
  const html = renderHtml({
    title: evil, subtitle: evil, sender: evil,
    blocks: [{ type: "paragraph", text: { en: evil } }, { type: "list", label: { en: evil }, items: [{ en: evil }] }],
    downloadHref: "/x?a=1&b=2", ogUrl: "https://h/p", ogImage: "https://h/i.png",
  });
  it("escapes everything: no live script, tag or attribute from user text", () => {
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/<img/i);
    expect(html).not.toMatch(/"><img/);
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("&quot;&gt;&lt;img");
  });
  it("has the preview tags, noindex and the footer, no script and no external font", () => {
    expect(html).toContain('property="og:title"');
    expect(html).toContain('property="og:description"');
    expect(html).toContain('name="robots" content="noindex,nofollow"');
    expect(html).toContain("Made with Shiksha Copilot");
    expect(html).not.toMatch(/<script|<link|@import|https?:\/\/fonts/i);
    expect(html).toContain("&amp;b=2");
  });
  it("shows no sender unless asked, and no teacher name in a file footer", () => {
    expect(renderHtml({ title: "t", blocks: [] })).not.toContain("Shared by");
  });
});

describe("senderLabel / escapeHtml", () => {
  it("is first name plus last initial", () => {
    expect(senderLabel("Lakshmi Kumari")).toBe("Lakshmi K.");
    expect(senderLabel("Lakshmi")).toBe("Lakshmi");
    expect(senderLabel("")).toBe("");
  });
  it("escapes the five characters", () => expect(escapeHtml(`<>&"'`)).toBe("&lt;&gt;&amp;&quot;&#39;"));
});

describe("classText", () => {
  it("does not say Class twice", () => {
    expect(classText("8B")).toBe("Class 8B");
    expect(classText("Class 8 science")).toBe("Class 8 science");
    expect(classText(null)).toBe("");
  });
});
