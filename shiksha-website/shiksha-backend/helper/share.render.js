// What a reader of a share sees. Pure: the server decides; the client's `include` is only a request.
const escapeHtml = (value) => String(value ?? "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const withBreaks = (text) => escapeHtml(text).replace(/\r?\n/g, "<br>");

function pickLanguage(block, language) {
  const pick = (bi) => {
    if (!bi) return bi;
    if (language === "en") return { en: bi.en };
    if (language === "te") return { te: bi.te };
    return { en: bi.en, te: bi.te };
  };
  return { ...block, label: pick(block.label), text: pick(block.text), items: block.items?.map(pick) };
}

// Teacher notes and answer keys only go to other teachers who were given them; never to anyone else.
// The recipient of a link, of a school share or of a named share is not told which; the owner decides per grant.
function selectBlocks(blocks, { include = {}, language = "both", audienceKind } = {}) {
  const teacherOnly = audienceKind === "named" || audienceKind === "school";
  const allowNotes = teacherOnly && include?.teacherNotes === true;
  const allowKey = teacherOnly && include?.answerKey === true;
  return (blocks ?? [])
    .filter((b) => b.role === "content" || b.role === undefined || (b.role === "teacher_note" && allowNotes) || (b.role === "answer_key" && allowKey))
    .map((b) => pickLanguage(typeof b.toObject === "function" ? b.toObject() : b, language));
}

const langs = (bi) => ["en", "te"].filter((l) => bi?.[l]).map((l) => ({ l, v: bi[l] }));
const BI = (bi) => langs(bi).map(({ l, v }) => `<span lang="${l}">${withBreaks(v)}</span>`).join("<br>");

function renderBlock(b) {
  const label = b.label && langs(b.label).length ? `<h2>${BI(b.label)}</h2>` : "";
  if (b.type === "heading") return `<h2>${BI(b.text)}</h2>`;
  if (b.type === "paragraph") return `${label}<p>${BI(b.text)}</p>`;
  const tag = b.type === "steps" ? "ol" : "ul";
  return `${label}<${tag}>${(b.items ?? []).map((i) => `<li>${BI(i)}</li>`).join("")}</${tag}>`;
}

const firstParagraph = (blocks) => {
  const p = blocks.find((b) => b.type === "paragraph" && langs(b.text).length);
  return p ? langs(p.text)[0].v.slice(0, 120) : "";
};

function renderHtml({ title, subtitle, blocks, sender, downloadHref, ogUrl, ogImage, langLinks = [] }) {
  const description = firstParagraph(blocks);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title>
<meta name="robots" content="noindex,nofollow">
<meta property="og:title" content="${escapeHtml(title)}"><meta property="og:description" content="${escapeHtml(description)}">
<meta property="og:type" content="article">${ogUrl ? `<meta property="og:url" content="${escapeHtml(ogUrl)}">` : ""}${ogImage ? `<meta property="og:image" content="${escapeHtml(ogImage)}">` : ""}
<style>body{font:16px/1.5 "Noto Sans Telugu",system-ui,sans-serif;max-width:40rem;margin:0 auto;padding:1rem;color:#1a1a1a}h1{font-size:1.4rem}h2{font-size:1.1rem;margin-top:1.2rem}.meta{color:#555;font-size:.9rem}.dl{display:inline-block;margin:1rem 0;padding:.6rem 1rem;border:1px solid #333;border-radius:.5rem;color:inherit}footer{margin-top:2rem;color:#777;font-size:.85rem}</style>
</head><body>
${sender ? `<p class="meta">Shared by ${escapeHtml(sender)}</p>` : ""}<h1>${escapeHtml(title)}</h1>${subtitle ? `<p class="meta">${escapeHtml(subtitle)}</p>` : ""}
${langLinks.length ? `<p class="meta">${langLinks.map((l) => `<a href="${escapeHtml(l.href)}">${escapeHtml(l.label)}</a>`).join(" · ")}</p>` : ""}
${blocks.map(renderBlock).join("\n")}
${downloadHref ? `<p><a class="dl" href="${escapeHtml(downloadHref)}">Download</a></p>` : ""}
<footer>Made with Shiksha Copilot</footer>
</body></html>`;
}

// First name plus the initial of the last name, only when the owner chose to show it.
const senderLabel = (name) => {
  const parts = String(name ?? "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "";
  return parts.length === 1 ? parts[0] : `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
};

// "8B" reads as "Class 8B"; a label that already says "Class 8 science" is left as it is
const classText = (label) => (label ? (/^class\b/i.test(label) ? label : `Class ${label}`) : "");

module.exports = { classText, escapeHtml, selectBlocks, renderHtml, senderLabel, pickLanguage };
