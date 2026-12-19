"use strict";
// Bills and the payment ledger. Files on disk, no database.
// The ledger is append-only JSONL: one line per credited payment, keyed by billCode
// so a repeated callback or redirect can never credit the same bill twice.

const fs = require("fs");
const path = require("path");
const cfg = require("./config");

fs.mkdirSync(cfg.dataDir, { recursive: true });
const BILLS = path.join(cfg.dataDir, "bills.json");
const LEDGER = path.join(cfg.dataDir, "ledger.jsonl");

function readBills() {
  try { return JSON.parse(fs.readFileSync(BILLS, "utf8")); } catch { return {}; }
}
function writeBills(all) {
  const tmp = BILLS + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(all, null, 2));
  fs.renameSync(tmp, BILLS);
}
function putBill(bill) {
  const all = readBills();
  all[bill.billCode] = bill;
  writeBills(all);
  return bill;
}
function getBill(code) { return readBills()[code] || null; }
function updateBill(code, patch) {
  const all = readBills();
  if (!all[code]) return null;
  all[code] = { ...all[code], ...patch };
  writeBills(all);
  return all[code];
}

let credited = null;
function loadLedger() {
  if (credited) return readLedgerRaw();
  credited = new Set();
  for (const e of readLedgerRaw()) credited.add(e.billCode);
  return readLedgerRaw();
}
function readLedgerRaw() {
  if (!fs.existsSync(LEDGER)) return [];
  return fs.readFileSync(LEDGER, "utf8").split("\n").filter(Boolean).map((l) => {
    try { return JSON.parse(l); } catch { return null; }
  }).filter(Boolean);
}
function isCredited(billCode) { loadLedger(); return credited.has(billCode); }

// Returns {ok:true, entry} the first time, {ok:false, reason:"already_credited"} after.
function credit(entry) {
  loadLedger();
  if (credited.has(entry.billCode)) return { ok: false, reason: "already_credited" };
  const full = { ...entry, recordedAt: new Date().toISOString() };
  fs.appendFileSync(LEDGER, JSON.stringify(full) + "\n");
  credited.add(entry.billCode);
  return { ok: true, entry: full };
}

function ledgerSummary() {
  const entries = loadLedger();
  const byShelter = {};
  for (const e of entries) {
    const k = e.shelterId || "unassigned";
    byShelter[k] = byShelter[k] || { shelterId: k, shelterName: e.shelterName || k, amountSen: 0, gifts: 0 };
    byShelter[k].amountSen += e.amountSen;
    byShelter[k].gifts += 1;
  }
  return {
    totalSen: entries.reduce((s, e) => s + e.amountSen, 0),
    gifts: entries.length,
    shelters: Object.values(byShelter).sort((a, b) => b.amountSen - a.amountSen),
    recent: entries.slice(-25).reverse(),
  };
}

module.exports = { putBill, getBill, updateBill, credit, isCredited, ledgerSummary, readLedgerRaw };
