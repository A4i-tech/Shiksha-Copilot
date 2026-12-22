const express = require("express");
const { createProxyMiddleware } = require("http-proxy-middleware");
const { EXCEL_MAX_BYTES } = require("../config/constants");
const router = express.Router();

router.get("/", (req, res) => res.send("Shikshana Backend!"));

router.get(["/health", "/api/health"], (req, res) => res.json({
	status: "healthy",
	build: process.env.SHIKSHA_COPILOT_BUILD || null,
}));

router.get("/api/upload-limits", (req, res) => res.json({ excelMaxBytes: EXCEL_MAX_BYTES }));

router.get(["/health-api", "/api/health-api"], createProxyMiddleware({
  target: process.env.LLM_API_BASE_URL,
  changeOrigin: true,
  pathRewrite: () => "/health",
  on: {
    error: (err, req, res) => {
      res.status(503).json({ status: "error", message: "API unreachable" });
    },
  },
}));

module.exports = router;