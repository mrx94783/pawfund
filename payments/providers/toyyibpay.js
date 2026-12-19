"use strict";
// toyyibPay (Malaysia) — FPX online banking.
// API reference: https://toyyibpay.com/apireference/
// Sandbox host: https://dev.toyyibpay.com  (needs a free sandbox account for a key + category)

const crypto = require("crypto");
const cfg = require("../lib/config");
const { postForm } = require("../lib/http");

const id = "toyyibpay";

function secret() {
  const s = cfg.toyyibpay.secretKey;
  if (!s) throw new Error("TOYYIBPAY_SECRET_KEY is not set");
  return s;
}

// Documented callback hash: MD5(userSecretKey + status + order_id + refno + "ok")
function callbackHash({ status, orderId, refno }, key = cfg.toyyibpay.secretKey) {
  return crypto.createHash("md5").update(`${key}${status}${orderId}${refno}ok`).digest("hex");
}

function rmToSen(v) {
  const n = Number(String(v).trim());
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100);
}

async function createBill(bill) {
  if (!cfg.toyyibpay.categoryCode) throw new Error("TOYYIBPAY_CATEGORY_CODE is not set");
  const fields = {
    userSecretKey: secret(),
    categoryCode: cfg.toyyibpay.categoryCode,
    billName: bill.billName.slice(0, 30),
    billDescription: bill.billDescription.slice(0, 100),
    billPriceSetting: 1,
    billPayorInfo: 0, // open bill: no payer account needed to pay
    billAmount: bill.amountSen,
    billReturnUrl: bill.returnUrl,
    billCallbackUrl: bill.callbackUrl,
    billExternalReferenceNo: bill.billCode,
    billTo: (bill.donorName || "").slice(0, 100),
    billEmail: "",
    billPhone: "",
    billSplitPayment: 0,
    billPaymentChannel: 0, // FPX
    billContentEmail: "",
    billExpiryDays: 3,
  };
  const res = await postForm(`${cfg.toyyibpay.base}/index.php/api/createBill`, fields);
  const text = (res.text || "").trim();

  // Success is HTTP 200 with [{"BillCode":"xxxx"}]. Failures are also HTTP 200:
  // either {"status":"error","msg":"..."} or a plain-text code such as [KEY-DID-NOT-EXIST].
  let parsed = null;
  try { parsed = JSON.parse(text); } catch { /* plain text failure */ }
  if (Array.isArray(parsed) && parsed[0] && parsed[0].BillCode) {
    return { billCode: parsed[0].BillCode, url: `${cfg.toyyibpay.base}/${parsed[0].BillCode}`, raw: text };
  }
  const msg = parsed && parsed.msg ? parsed.msg : text;
  throw new Error(`toyyibPay createBill failed: ${msg}`);
}

async function verifyCallback({ form }) {
  const status = String(form.status || "");
  const orderId = String(form.order_id || "");
  const refno = String(form.refno || "");
  const billCode = String(form.billcode || "");
  const received = String(form.hash || "").toLowerCase();
  const expected = callbackHash({ status, orderId, refno });
  const ok = received.length === expected.length &&
    crypto.timingSafeEqual(Buffer.from(received), Buffer.from(expected));
  return {
    ok,
    reason: ok ? null : "bad_hash",
    billCode,
    orderId,
    status,                       // 1 success, 2 pending, 3 fail
    paid: status === "1",
    amountSen: rmToSen(form.amount),
    refno,
    channel: form.fpx_transaction_id ? "FPX" : "",
    raw: form,
  };
}

// Authoritative status: the return URL query is not trusted, this API call is.
async function fetchStatus(billCode) {
  const res = await postForm(`${cfg.toyyibpay.base}/index.php/api/getBillTransactions`, {
    billCode,
    userSecretKey: secret(),
    billpaymentStatus: "1",
  });
  let rows = null;
  try { rows = JSON.parse(res.text); } catch { rows = null; }
  if (!Array.isArray(rows) || rows.length === 0) return { paid: false, amountSen: null, refno: null };
  const row = rows[0]; // newest first
  return {
    paid: String(row.billpaymentStatus) === "1",
    amountSen: rmToSen(row.billpaymentAmount),
    refno: row.billpaymentInvoiceNo || null,
    channel: row.billpaymentChannel || null,
    paidAt: row.billPaymentDate || null,
  };
}

module.exports = { id, label: "toyyibPay (FPX)", createBill, verifyCallback, fetchStatus, callbackHash };
