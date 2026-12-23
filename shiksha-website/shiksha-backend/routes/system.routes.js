const express = require("express");
const { EXCEL_MAX_BYTES } = require("../config/constants");
const router = express.Router();

router.get("/", (req, res) => res.send("Shikshana Backend!"));

router.get("/api/upload-limits", (req, res) => res.json({ excelMaxBytes: EXCEL_MAX_BYTES }));

module.exports = router;
