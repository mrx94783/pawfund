"use strict";
const fs = require("fs");
const path = require("path");

// Load payments/.env if present (KEY=value lines, # comments). Never committed with real keys.
function loadEnvFile(file = path.join(__dirname, "..", ".env")) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#") || !t.includes("=")) continue;
    const i = t.indexOf("=");
    const k = t.slice(0, i).trim();
    const v = t.slice(i + 1).trim().replace(/^["']|["']$/g, "");
    if (!(k in process.env)) process.env[k] = v;
  }
}

loadEnvFile();

const cfg = {
  port: Number(process.env.PORT || 8099),
  publicBaseUrl: (process.env.PUBLIC_BASE_URL || `http://localhost:${process.env.PORT || 8099}`).replace(/\/$/, ""),
  provider: (process.env.PAY_PROVIDER || "simulator").toLowerCase(),
  dataDir: process.env.DATA_DIR || path.join(__dirname, "..", "data"),
  siteDir: process.env.SITE_DIR || path.join(__dirname, "..", "..", "docs"),

  toyyibpay: {
    mode: (process.env.TOYYIBPAY_MODE || "sandbox").toLowerCase(),
    secretKey: process.env.TOYYIBPAY_SECRET_KEY || "",
    categoryCode: process.env.TOYYIBPAY_CATEGORY_CODE || "",
  },
  billplz: {
    mode: (process.env.BILLPLZ_MODE || "sandbox").toLowerCase(),
    secretKey: process.env.BILLPLZ_SECRET_KEY || "",
    collectionId: process.env.BILLPLZ_COLLECTION_ID || "",
    xSignatureKey: process.env.BILLPLZ_XSIGNATURE_KEY || "",
  },
};

cfg.toyyibpay.base = cfg.toyyibpay.mode === "live" ? "https://toyyibpay.com" : "https://dev.toyyibpay.com";
cfg.billplz.base = cfg.billplz.mode === "live" ? "https://www.billplz.com" : "https://www.billplz-sandbox.com";

module.exports = cfg;
