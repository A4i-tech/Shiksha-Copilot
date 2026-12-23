// Multipart upload for a teacher's own material (#863): memory storage, one file, the real type read from the bytes.
// The client's file name and MIME type are data only. The manager stores req.detected, never file.mimetype.
const multer = require("multer");

const MB = 1024 * 1024;
const ALLOWED_MIME = new Set([
  "image/jpeg", "image/jpg", "image/png", "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);
const MAX_IMAGE_BYTES = 5 * MB;
const MAX_DOC_BYTES = 10 * MB;

const startsWith = (buffer, hex) => buffer.length >= hex.length / 2 && buffer.subarray(0, hex.length / 2).equals(Buffer.from(hex, "hex"));

// legacy .doc and macro .docm are not accepted. XLSX and PPTX also start with a zip header, so DOCX needs its own entry.
// Reads the zip central directory and needs both entry names exactly, so a name in file data or a longer name does not match.
const isDocx = (buffer) => {
  const eocd = buffer.lastIndexOf(Buffer.from("504b0506", "hex"));
  if (!startsWith(buffer, "504b0304") || eocd < 0 || buffer.length < eocd + 22) return false;
  const names = new Set();
  let pos = buffer.readUInt32LE(eocd + 16);
  for (let i = buffer.readUInt16LE(eocd + 10); i > 0 && pos + 46 <= buffer.length && buffer.readUInt32LE(pos) === 0x02014b50; i--) {
    const end = pos + 46 + buffer.readUInt16LE(pos + 28);
    names.add(buffer.toString("utf8", pos + 46, end));
    pos = end + buffer.readUInt16LE(pos + 30) + buffer.readUInt16LE(pos + 32);
  }
  return names.has("[Content_Types].xml") && names.has("word/document.xml");
};

function detectType(buffer) {
  if (startsWith(buffer, "ffd8ff")) return { ext: "jpg", mime: "image/jpeg", maxBytes: MAX_IMAGE_BYTES };
  if (startsWith(buffer, "89504e470d0a1a0a")) return { ext: "png", mime: "image/png", maxBytes: MAX_IMAGE_BYTES };
  if (startsWith(buffer, Buffer.from("%PDF-").toString("hex"))) return { ext: "pdf", mime: "application/pdf", maxBytes: MAX_DOC_BYTES };
  if (isDocx(buffer)) return { ext: "docx", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", maxBytes: MAX_DOC_BYTES };
  return null;
}

// strip separators and control characters, cut at 120; it is escaped again on output
const cleanFileName = (name) => String(name ?? "").replace(/[\\/\u0000-\u001f\u007f]+/g, "_").replace(/^\.+/, "").trim().slice(0, 120);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_DOC_BYTES, files: 1, fields: 8, fieldSize: 2048 },
  fileFilter: (req, file, cb) => {
    if (ALLOWED_MIME.has(file.mimetype)) return cb(null, true);
    const error = new Error("Use a photo, PDF or Word (.docx) file.");
    error.code = "UNSUPPORTED_TYPE";
    return cb(error);
  },
}).single("file");

function savedWorkUpload(req, res, next) {
  upload(req, res, (error) => {
    if (error) {
      if (error.code === "LIMIT_FILE_SIZE") return res.status(413).json({ success: false, message: "Photos up to 5 MB, PDF or Word up to 10 MB." });
      if (error.code === "UNSUPPORTED_TYPE") return res.status(415).json({ success: false, message: error.message });
      return res.status(400).json({ success: false, message: error.message });
    }
    if (!req.file) return res.status(400).json({ success: false, message: "Choose a file to upload." });
    const detected = detectType(req.file.buffer);
    if (!detected) return res.status(400).json({ success: false, message: "File content does not match its type." });
    if (req.file.buffer.length > detected.maxBytes) return res.status(413).json({ success: false, message: "Photos up to 5 MB, PDF or Word up to 10 MB." });
    req.detected = { ext: detected.ext, mime: detected.mime };
    req.cleanFileName = cleanFileName(req.file.originalname);
    return next();
  });
}

module.exports = { savedWorkUpload, detectType, cleanFileName, MAX_IMAGE_BYTES, MAX_DOC_BYTES };
