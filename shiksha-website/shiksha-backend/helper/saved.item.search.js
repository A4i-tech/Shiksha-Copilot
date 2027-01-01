const biText = (bi) => (bi ? [bi.en, bi.te].filter(Boolean).join(" ") : "");

// NFC, lower case, title + chapter + subtype + file name + all block text in both languages. Rebuilt on every write.
function buildSearchText(item) {
  const parts = [item.title, item.chapterTitle, item.chapterPath, item.subtype, item.upload?.originalName];
  for (const b of item.blocks ?? []) {
    parts.push(biText(b.label), biText(b.text));
    for (const i of b.items ?? []) parts.push(biText(i));
  }
  return parts.filter(Boolean).join(" ").normalize("NFC").toLowerCase().slice(0, 20000);
}

const escapeRegex = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// a short piece of the text around the first hit, for the list row
function snippetFor(searchText, q) {
  const text = String(searchText ?? "");
  const at = text.indexOf(String(q).normalize("NFC").toLowerCase());
  if (at < 0) return "";
  const start = Math.max(0, at - 30);
  return `${start > 0 ? "..." : ""}${text.slice(start, at + q.length + 50)}...`;
}

module.exports = { buildSearchText, escapeRegex, snippetFor };
