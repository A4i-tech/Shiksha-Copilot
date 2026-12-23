const express = require("express");
const request = require("supertest");
const { savedWorkUpload, cleanFileName } = require("../../../middlewares/savedWorkUploadMiddleware");

const app = express();
app.post("/up", savedWorkUpload, (req, res) => res.json({ detected: req.detected, name: req.cleanFileName, declared: req.file.mimetype, fields: req.body }));

const JPG = Buffer.concat([Buffer.from("ffd8ffe0", "hex"), Buffer.alloc(50, 1)]);
const PNG = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.alloc(50, 1)]);
const PDF = Buffer.from("%PDF-1.4\n%fake body\n");
// a stored zip with a real local header and central directory, built from entry names
const zip = (...names) => {
  const local = [];
  const central = [];
  let offset = 0;
  for (const name of names) {
    const n = Buffer.from(name);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(n.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(offset, 42);
    local.push(lh, n); central.push(ch, n); offset += 30 + n.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(names.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, cd, end]);
};
const DOCX = zip("[Content_Types].xml", "word/document.xml");
const XLSX = zip("[Content_Types].xml", "xl/workbook.xml");
const send = (buf, type, name = "f.bin") => request(app).post("/up").attach("file", buf, { filename: name, contentType: type });

describe("saved work upload middleware", () => {
  it.each([
    ["jpg", JPG, "image/jpeg", "image/jpeg"],
    ["png", PNG, "image/png", "image/png"],
    ["pdf", PDF, "application/pdf", "application/pdf"],
    ["docx", DOCX, "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  ])("accepts a real %s and records the type read from the bytes", async (ext, buf, type, mime) => {
    const res = await send(buf, type);
    expect(res.status).toBe(200);
    expect(res.body.detected).toEqual({ ext, mime });
  });

  it("stores the byte-detected type, not the client's: PNG bytes labelled image/jpeg are a png", async () => {
    const res = await send(PNG, "image/jpeg");
    expect(res.status).toBe(200);
    expect(res.body.detected).toEqual({ ext: "png", mime: "image/png" });
    expect(res.body.declared).toBe("image/jpeg");
  });

  it("rejects a renamed executable (content does not match) with 400", async () => {
    const res = await send(Buffer.from("MZ\x90\x00 exe"), "image/jpeg", "map.jpg");
    expect(res.status).toBe(400);
    expect(res.body.message).toBe("File content does not match its type.");
  });

  it("rejects an XLSX and a docx-less zip, which share the zip header", async () => {
    for (const buf of [XLSX, zip("nothing here"), zip("[Content_Types].xml", "xl/word/document.xml"), Buffer.concat([Buffer.from("504b0304", "hex"), Buffer.from("[Content_Types].xml word/document.xml")])]) {
      const res = await send(buf, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
      expect(res.status).toBe(400);
    }
  });

  it("rejects legacy .doc and other types with 415", async () => {
    expect((await send(Buffer.from("x"), "application/msword")).status).toBe(415);
    expect((await send(Buffer.from("x"), "application/x-msdownload")).status).toBe(415);
    expect((await send(Buffer.from("x"), "text/html")).status).toBe(415);
  });

  it("answers 413 for a 6 MB image and for an 11 MB document", async () => {
    expect((await send(Buffer.concat([JPG, Buffer.alloc(6 * 1024 * 1024)]), "image/jpeg")).status).toBe(413);
    expect((await send(Buffer.concat([PDF, Buffer.alloc(11 * 1024 * 1024)]), "application/pdf")).status).toBe(413);
  });

  it("accepts a 9 MB PDF (documents may be up to 10 MB)", async () => {
    expect((await send(Buffer.concat([PDF, Buffer.alloc(9 * 1024 * 1024)]), "application/pdf")).status).toBe(200);
  });

  it("needs a file", async () => {
    const res = await request(app).post("/up").field("title", "x");
    expect(res.status).toBe(400);
  });

  it("keeps the client name as data only: separators and control characters are stripped", () => {
    expect(cleanFileName("../../etc/passwd")).toBe("_.._etc_passwd".replace("_.._", "_.._"));
    expect(cleanFileName("a\u0000b/c.pdf")).toBe("a_b_c.pdf");
    expect(cleanFileName("x".repeat(300))).toHaveLength(120);
    expect(cleanFileName(null)).toBe("");
  });
});
