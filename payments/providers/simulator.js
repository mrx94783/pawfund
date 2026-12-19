"use strict";
// Local sandbox provider. It speaks toyyibPay's documented protocol (bill code, hosted
// payment page, MD5-signed callback, return URL) so the application code that runs here is
// the same code that runs against dev.toyyibpay.com. Nothing here touches money.
//
// This is labelled SIMULATOR everywhere it surfaces. It is not a payment rail.

const crypto = require("crypto");
const cfg = require("../lib/config");
const store = require("../lib/store");
const { callbackHash } = require("./toyyibpay");

const id = "simulator";
const SIM_SECRET = process.env.SIM_SECRET_KEY || "sim-secret-not-a-real-key";

function makeCode() {
  const alphabet = "abcdefghijkmnpqrstuvwxyz23456789";
  let s = "";
  const bytes = crypto.randomBytes(8);
  for (let i = 0; i < 8; i++) s += alphabet[bytes[i] % alphabet.length];
  return s;
}

async function createBill(bill) {
  return { billCode: bill.billCode, url: `${cfg.publicBaseUrl}/sim/pay/${bill.billCode}`, raw: { simulated: true } };
}

// The simulator signs exactly like toyyibPay, so the real callback handler verifies it.
function signCallback({ status, orderId, refno }) {
  return callbackHash({ status, orderId, refno }, SIM_SECRET);
}

async function verifyCallback({ form }) {
  const status = String(form.status || "");
  const orderId = String(form.order_id || "");
  const refno = String(form.refno || "");
  const received = String(form.hash || "").toLowerCase();
  const expected = signCallback({ status, orderId, refno });
  const ok = received.length === expected.length && crypto.timingSafeEqual(Buffer.from(received), Buffer.from(expected));
  return {
    ok,
    reason: ok ? null : "bad_hash",
    billCode: String(form.billcode || ""),
    orderId,
    status,
    paid: status === "1",
    amountSen: form.amount ? Math.round(Number(form.amount) * 100) : null,
    refno,
    channel: "FPX (simulated)",
    raw: form,
  };
}

async function fetchStatus(billCode) {
  const bill = store.getBill(billCode);
  if (!bill) return { paid: false, amountSen: null, refno: null };
  return {
    paid: bill.status === "paid",
    amountSen: bill.status === "paid" ? bill.amountSen : null,
    refno: bill.simRefno || null,
    channel: "FPX (simulated)",
    paidAt: bill.paidAt || null,
  };
}

module.exports = { id, label: "Local sandbox simulator", createBill, verifyCallback, fetchStatus, signCallback, SIM_SECRET, makeCode };
