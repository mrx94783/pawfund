"use strict";
// Billplz (Malaysia) — FPX and cards.
// API docs: https://www.billplz.com/api   Sandbox host: https://www.billplz-sandbox.com
// Amounts are in cents. Auth is HTTP Basic with the secret key as username.

const crypto = require("crypto");
const cfg = require("../lib/config");
const { postForm, getText, basicAuth } = require("../lib/http");

const id = "billplz";

function require_(name, v) { if (!v) throw new Error(`${name} is not set`); return v; }

async function createBill(bill) {
  const key = require_("BILLPLZ_SECRET_KEY", cfg.billplz.secretKey);
  const collection = require_("BILLPLZ_COLLECTION_ID", cfg.billplz.collectionId);
  const fields = {
    collection_id: collection,
    email: bill.donorEmail,
    mobile: bill.donorPhone || "",
    name: bill.donorName,
    amount: bill.amountSen,
    callback_url: bill.callbackUrl,
    description: bill.billDescription.slice(0, 200),
    redirect_url: bill.returnUrl,
    reference_1: bill.billCode,
    reference_1_label: "PawFund bill",
  };
  const res = await postForm(`${cfg.billplz.base}/api/v3/bills`, fields, {
    Authorization: basicAuth(key),
  });
  let body = null;
  try { body = JSON.parse(res.text); } catch { body = null; }
  if (body && body.id && body.url) return { billCode: body.id, url: body.url, raw: body };
  const msg = body && body.error ? JSON.stringify(body.error) : (res.text || "").slice(0, 200);
  throw new Error(`Billplz createBill failed (HTTP ${res.status}): ${msg}`);
}

// Billplz signs the raw request body with HMAC-SHA256 using the X-Signature key.
function verifySignature(rawBody, header, key = cfg.billplz.xSignatureKey) {
  if (!key || !header) return false;
  const expected = crypto.createHmac("sha256", key).update(rawBody, "utf8").digest("hex");
  const a = Buffer.from(String(header).toLowerCase());
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function verifyCallback({ rawBody, headers, form }) {
  const sig = headers["x-signature"];
  const ok = verifySignature(rawBody, sig);
  const paid = String(form.paid || "").toLowerCase() === "true";
  return {
    ok,
    reason: ok ? null : "bad_signature",
    billCode: String(form.id || ""),
    orderId: String(form.reference_1 || ""),
    status: paid ? "1" : "3",
    paid,
    amountSen: form.amount ? Number(form.amount) : null,
    refno: String(form.transaction_id || form.id || ""),
    channel: "FPX",
    raw: form,
  };
}

async function fetchStatus(billCode) {
  const key = require_("BILLPLZ_SECRET_KEY", cfg.billplz.secretKey);
  const res = await getText(`${cfg.billplz.base}/api/v3/bills/${encodeURIComponent(billCode)}`, {
    Authorization: basicAuth(key),
  });
  let body = null;
  try { body = JSON.parse(res.text); } catch { body = null; }
  if (!body) return { paid: false, amountSen: null, refno: null };
  return {
    paid: body.paid === true || String(body.paid) === "true",
    amountSen: body.amount != null ? Number(body.amount) : null,
    refno: body.transaction_id || null,
    channel: "FPX",
    paidAt: body.paid_at || null,
  };
}

module.exports = { id, label: "Billplz (FPX)", createBill, verifyCallback, fetchStatus, verifySignature };
