// Public share page: no login, no cookie, no write on read. The token is a capability for one artefact.
const shares = require("../managers/share.manager");
const { selectBlocks, renderHtml } = require("../helper/share.render");

const HEADERS = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};
const MESSAGES = { 404: "This link is not available", 410: "This link has been turned off" };

const send = (res, status, body, type = "text/html; charset=utf-8", extra = {}) => {
  res.set(HEADERS).set(extra).status(status).type(type);
  return res.send(body);
};
const page = (title, text) => renderHtml({ title, blocks: [{ type: "paragraph", text: { en: text } }] });
const fail = (res, status) => send(res, status, page(MESSAGES[status], status === 410 ? "The person who shared it turned it off." : "Check the link and try again."));

const ownLang = (grant, wanted) => (grant.language === "both" && ["en", "te", "both"].includes(wanted) ? wanted : grant.language);

module.exports = {
  page: async (req, res) => {
    const r = await shares.resolveLink(req.params.token);
    if (r.status !== 200) return fail(res, r.status);
    const { grant, item, sender } = r;
    const lang = ownLang(grant, req.query.lang);
    const base = `${req.baseUrl}/public/s/${req.params.token}`;
    const blocks = item.upload ? [] : selectBlocks(item.blocks, { include: grant.include, language: lang, audienceKind: "link" });
    // the language toggle is a plain link, only when the owner shared both languages
    const langLinks = grant.language === "both" ? [{ label: "English", href: "?lang=en" }, { label: "తెలుగు", href: "?lang=te" }, { label: "Both", href: "?lang=both" }] : [];
    const html = renderHtml({
      title: item.title, subtitle: item.sectionLabel ? `Class ${item.sectionLabel}` : "", blocks, sender, langLinks,
      downloadHref: item.upload ? `${base}/file` : `${base}/download${lang !== grant.language ? `?lang=${lang}` : ""}`,
      ogUrl: undefined,
    });
    return send(res, 200, html);
  },
  // an uploaded file: a short-lived signed link, never the blob URL itself and never stored
  file: async (req, res) => {
    const r = await shares.linkFileUrl(req.params.token);
    if (r.status !== 200) return fail(res, r.status);
    res.set(HEADERS).set("Location", r.url);
    return res.status(302).end();
  },
  // an artefact as a file: the same page, offline, as an attachment
  download: async (req, res) => {
    const r = await shares.resolveLink(req.params.token);
    if (r.status !== 200 || r.item.upload) return fail(res, r.status === 200 ? 404 : r.status);
    const lang = ownLang(r.grant, req.query.lang);
    const blocks = selectBlocks(r.item.blocks, { include: r.grant.include, language: lang, audienceKind: "link" });
    const html = renderHtml({ title: r.item.title, subtitle: r.item.sectionLabel ? `Class ${r.item.sectionLabel}` : "", blocks });
    const name = (r.item.title.replace(/[^A-Za-z0-9 _-]+/g, "").trim().replace(/\s+/g, "-").slice(0, 60) || `shiksha-${r.item.kind}`) + ".html";
    return send(res, 200, html, "text/html; charset=utf-8", { "Content-Disposition": `attachment; filename="${name}"` });
  },
  HEADERS,
};
