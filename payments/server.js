"use strict";
// PawFund payment service. Zero dependencies, Node 18+.
//
//   POST /api/bills                create a bill, return {billCode, url}
//   GET  /api/bill/:code           bill status
//   POST /api/callback/:provider   provider -> us, server to server
//   GET  /return/:provider         payer comes back; status is re-queried, not trusted
//   GET  /api/ledger               shelter totals + recent gifts
//   GET  /api/config               which provider is configured
//   GET  /sim/pay/:code            local sandbox checkout page (simulator only)
//
// The rule the whole file enforces: a gift is credited once, only after a verified
// provider signal whose amount matches the bill. Nothing the browser says is trusted.

const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const cfg = require("./lib/config");
const store = require("./lib/store");
const { shelterForPet } = require("./lib/shelters");
const simulator = require("./providers/simulator");

const PROVIDERS = {
  simulator: { adapter: simulator, callbackPath: "simulator" },
  toyyibpay: { adapter: require("./providers/toyyibpay"), callbackPath: "toyyibpay" },
  billplz: { adapter: require("./providers/billplz"), callbackPath: "billplz" },
};

const active = PROVIDERS[cfg.provider];
if (!active) {
  console.error(`Unknown PAY_PROVIDER "${cfg.provider}". Use simulator, toyyibpay or billplz.`);
  process.exit(1);
}

const MAX_SEN = 500000;   // RM5,000
const MIN_SEN = 100;      // RM1
const BILL_TTL_MS = 3 * 24 * 3600 * 1000;

/* ---------------- helpers ---------------- */

const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const win = hits.get(ip) || [];
  const fresh = win.filter((t) => now - t < 3600 * 1000);
  fresh.push(now);
  hits.set(ip, fresh);
  return fresh.length > 30;
}

function json(res, code, obj, extraHeaders = {}) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extraHeaders });
  res.end(body);
}

function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (c) => {
      data += c;
      if (data.length > limit) { reject(new Error("body too large")); req.destroy(); }
    });
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}

function parseForm(text) {
  const out = {};
  for (const [k, v] of new URLSearchParams(text)) out[k] = v;
  return out;
}

function newBillCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let s = "PF";
  const b = crypto.randomBytes(8);
  for (let i = 0; i < 8; i++) s += alphabet[b[i] % alphabet.length];
  return s;
}

const SHELTER_LABEL = (s) => s.name;

/* ---------------- bill creation ---------------- */

async function createBill(req, res) {
  const ip = req.socket.remoteAddress || "unknown";
  if (rateLimited(ip)) return json(res, 429, { error: "Too many bills from this address. Try again later." });

  let body;
  try { body = JSON.parse(await readBody(req)); } catch { return json(res, 400, { error: "Expected JSON body" }); }

  const petId = String(body.petId || "").slice(0, 40);
  const petName = String(body.petName || petId || "a rescue pet").slice(0, 60);
  const amountSen = Math.round(Number(body.amountSen));
  const donorName = String(body.donorName || "").trim().slice(0, 60) || "Anonymous donor";
  const donorEmail = String(body.donorEmail || "").trim().slice(0, 120);
  const donorPhone = String(body.donorPhone || "").trim().slice(0, 24);

  if (!Number.isFinite(amountSen) || amountSen < MIN_SEN || amountSen > MAX_SEN) {
    return json(res, 400, { error: `Amount must be between RM${MIN_SEN / 100} and RM${MAX_SEN / 100}.` });
  }
  if (cfg.provider === "billplz" && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(donorEmail)) {
    return json(res, 400, { error: "Billplz requires the donor's email address." });
  }

  const shelter = shelterForPet(petId);
  const billCode = newBillCode();
  const bill = {
    billCode,
    provider: cfg.provider,
    petId,
    petName,
    shelterId: shelter.id,
    shelterName: SHELTER_LABEL(shelter),
    amountSen,
    donorName,
    donorEmail,
    donorPhone,
    status: "created",
    createdAt: new Date().toISOString(),
    billName: `PawFund ${petName}`.slice(0, 30),
    billDescription: `Sponsorship for ${petName}, paid to ${SHELTER_LABEL(shelter)}`.slice(0, 100),
    returnUrl: `${cfg.publicBaseUrl}/return/${active.callbackPath}?billcode=${billCode}`,
    callbackUrl: `${cfg.publicBaseUrl}/api/callback/${active.callbackPath}`,
  };

  let created;
  try {
    created = await active.adapter.createBill(bill);
  } catch (err) {
    console.error("[createBill]", err.message);
    return json(res, 502, { error: "Payment provider rejected the bill", detail: err.message });
  }

  bill.billCode = created.billCode;     // provider may assign its own code
  bill.providerUrl = created.url;
  bill.expiresAt = new Date(Date.now() + BILL_TTL_MS).toISOString();
  store.putBill(bill);

  return json(res, 201, {
    billCode: bill.billCode,
    url: created.url,
    amountSen,
    shelter: { id: shelter.id, name: SHELTER_LABEL(shelter) },
    provider: cfg.provider,
  });
}

/* ---------------- credit ---------------- */

function creditIfValid(bill, signal, source) {
  if (!signal.paid) {
    store.updateBill(bill.billCode, { status: "failed", lastSignal: source });
    return { credited: false, reason: "not_paid" };
  }
  if (signal.amountSen == null || signal.amountSen !== bill.amountSen) {
    store.updateBill(bill.billCode, { status: "amount_mismatch", lastSignal: source });
    return { credited: false, reason: "amount_mismatch", expected: bill.amountSen, got: signal.amountSen };
  }
  const out = store.credit({
    billCode: bill.billCode,
    provider: bill.provider,
    refno: signal.refno,
    amountSen: signal.amountSen,
    currency: "MYR",
    shelterId: bill.shelterId,
    shelterName: bill.shelterName,
    petId: bill.petId,
    petName: bill.petName,
    donorName: bill.donorName,
    channel: signal.channel || null,
    paidAt: signal.paidAt || new Date().toISOString(),
    source,
  });
  store.updateBill(bill.billCode, { status: "paid", paidAt: new Date().toISOString(), refno: signal.refno });
  return { credited: out.ok, reason: out.ok ? null : out.reason };
}

/* ---------------- callbacks and returns ---------------- */

async function handleCallback(providerName, req, res) {
  const raw = await readBody(req);
  const form = parseForm(raw);
  const adapter = PROVIDERS[providerName] && PROVIDERS[providerName].adapter;
  if (!adapter) return json(res, 404, { error: "unknown provider" });

  const signal = await adapter.verifyCallback({ form, rawBody: raw, headers: req.headers });
  if (!signal.ok) {
    console.warn(`[callback:${providerName}] rejected: ${signal.reason}`);
    return json(res, 400, { ok: false, error: signal.reason });
  }
  const bill = store.getBill(signal.billCode);
  if (!bill) return json(res, 404, { ok: false, error: "unknown bill" });

  const result = creditIfValid(bill, signal, `callback:${providerName}`);
  console.log(`[callback:${providerName}] ${signal.billCode} paid=${signal.paid} credited=${result.credited} ${result.reason || ""}`);
  return json(res, 200, { ok: true, credited: result.credited, reason: result.reason || null });
}

async function handleReturn(providerName, req, res, url) {
  const adapter = PROVIDERS[providerName] && PROVIDERS[providerName].adapter;
  if (!adapter) return json(res, 404, { error: "unknown provider" });
  const billCode = url.searchParams.get("billcode") || url.searchParams.get("billplz[id]") || "";
  const bill = store.getBill(billCode);
  if (!bill) return redirect(res, "/?pay=unknown");

  // Re-query the provider. The query string is only a hint that someone came back.
  let status;
  try { status = await adapter.fetchStatus(billCode); } catch (e) { status = { paid: false, amountSen: null }; }
  if (status.paid) creditIfValid(bill, { ...status, paid: true }, `return:${providerName}`);
  return redirect(res, `/?pay=${status.paid ? "ok" : "pending"}&bill=${encodeURIComponent(billCode)}`);
}

function redirect(res, location) {
  res.writeHead(302, { Location: location, "Cache-Control": "no-store" });
  res.end();
}

/* ---------------- local sandbox checkout page ---------------- */

const BANKS = [
  ["MB2U0227", "Maybank2u"], ["BCBB0235", "CIMB Clicks"], ["PBB0233", "Public Bank"],
  ["RHB0218", "RHB Now"], ["HLB0224", "Hong Leong Connect"], ["BIMB0340", "Bank Islam"],
  ["AMBB0209", "AmBank"], ["ABB0233", "Affin Bank"], ["ABMB0212", "Alliance Bank"],
  ["BSN0601", "Bank Simpanan Nasional"], ["BKRM0602", "Bank Rakyat"], ["OCBC0229", "OCBC"],
  ["HSBC0223", "HSBC"], ["SCB0216", "Standard Chartered"], ["UOB0226", "UOB"],
  ["BMMB0341", "Bank Muamalat"], ["AGRO01", "Agrobank"], ["ABBB0233", "Affin Islamic"],
];

function simPage(bill, message) {
  const rm = (bill.amountSen / 100).toFixed(2);
  const rows = BANKS.map(([code, name]) => `
    <label class="bank"><input type="radio" name="bank" value="${code}" ${code === "MB2U0227" ? "checked" : ""}/>
      <span class="dot">${name.slice(0, 1)}</span><span>${name}</span></label>`).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>toyyibPay sandbox (simulated) — ${rm} MYR</title>
<style>
body{margin:0;font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;background:#eef1f5;color:#16202b}
.top{background:#0b3d91;color:#fff;padding:12px 20px;display:flex;justify-content:space-between;align-items:center}
.top b{font-size:18px;letter-spacing:.2px}
.sim{background:#ffd166;color:#5a3d00;font-size:12px;font-weight:700;padding:3px 8px;border-radius:999px}
.wrap{max-width:520px;margin:22px auto;background:#fff;border-radius:12px;box-shadow:0 1px 3px rgba(0,0,0,.12);overflow:hidden}
.head{padding:18px 20px;border-bottom:1px solid #e6ebf1}
.head .amt{font-size:30px;font-weight:700}
.head .m{color:#5b6b7c;font-size:13px}
.body{padding:18px 20px}
h4{margin:0 0 10px;font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:#5b6b7c}
.bank{display:flex;align-items:center;gap:10px;padding:9px 10px;border:1px solid #e6ebf1;border-radius:8px;margin-bottom:7px;cursor:pointer;font-size:14px}
.bank:hover{border-color:#0b3d91;background:#f7f9fc}
.dot{width:24px;height:24px;border-radius:6px;background:#e8eef7;color:#0b3d91;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:13px}
.btns{display:flex;gap:10px;margin-top:16px}
button{font:inherit;font-weight:650;padding:11px 16px;border-radius:9px;border:0;cursor:pointer}
.pay{background:#0b3d91;color:#fff;flex:1}
.fail{background:#fff;color:#a4262c;border:1px solid #f0c8c8}
.foot{padding:12px 20px;background:#f7f9fc;color:#5b6b7c;font-size:12px;border-top:1px solid #e6ebf1}
.msg{margin:0 0 14px;padding:10px 12px;border-radius:8px;background:#fff4e5;color:#8a5a00;font-size:13px}
code{font-family:ui-monospace,Menlo,monospace}
</style></head><body>
<div class="top"><b>toyyibPay</b><span class="sim">SANDBOX · SIMULATED · NO MONEY MOVES</span></div>
<div class="wrap">
  <div class="head">
    <div class="amt">RM ${rm}</div>
    <div class="m">${bill.billName} · bill <code>${bill.billCode}</code></div>
    <div class="m">Paying to ${bill.shelterName}</div>
  </div>
  <div class="body">
    ${message ? `<p class="msg">${message}</p>` : ""}
    <form method="POST" action="/sim/pay/${bill.billCode}">
      <h4>Online banking (FPX)</h4>
      ${rows}
      <div class="btns">
        <button class="pay" name="outcome" value="success" type="submit">Pay RM ${rm}</button>
        <button class="fail" name="outcome" value="fail" type="submit">Simulate a failed payment</button>
      </div>
    </form>
  </div>
  <div class="foot">This page is a local simulator of toyyibPay's sandbox, because the entrant has not opened a
  payment account. It signs and posts the same callback toyyibPay does, so the application's verification code runs
  for real. Connect a toyyibPay sandbox key and this page is replaced by dev.toyyibpay.com.</div>
</div></body></html>`;
}

async function handleSimPage(req, res, url, code, method) {
  if (cfg.provider !== "simulator") return json(res, 404, { error: "simulator disabled" });
  const bill = store.getBill(code);
  if (!bill) return json(res, 404, { error: "unknown bill" });
  if (method === "GET") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    return res.end(simPage(bill, ""));
  }
  const raw = await readBody(req);
  const form = parseForm(raw);
  const ok = form.outcome === "success";
  const refno = "SIM" + Date.now().toString().slice(-10);
  store.updateBill(code, { simRefno: refno, status: ok ? "paid" : "failed", paidAt: ok ? new Date().toISOString() : null });

  const status = ok ? "1" : "3";
  const callback = new URLSearchParams({
    refno, status, reason: ok ? "success" : "declined", billcode: code,
    order_id: bill.billCode, amount: (bill.amountSen / 100).toFixed(2),
    transaction_time: new Date().toISOString(), hash: simulator.signCallback({ status, orderId: bill.billCode, refno }),
  });
  try {
    await fetch(bill.callbackUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: callback.toString(),
      signal: AbortSignal.timeout(8000),
    });
  } catch (e) {
    console.error("[sim] callback failed:", e.message);
  }
  const ret = new URL(bill.returnUrl);
  ret.searchParams.set("status_id", status);
  ret.searchParams.set("order_id", bill.billCode);
  return redirect(res, ret.pathname + "?" + ret.searchParams.toString());
}

/* ---------------- static files ---------------- */

const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json", ".css": "text/css", ".png": "image/png", ".mp4": "video/mp4", ".ipynb": "application/json", ".md": "text/markdown; charset=utf-8" };

function serveStatic(req, res, url) {
  let p = decodeURIComponent(url.pathname);
  if (p === "/") p = "/index.html";
  const file = path.join(cfg.siteDir, path.normalize(p).replace(/^(\.\.[/\\])+/, ""));
  if (!file.startsWith(cfg.siteDir)) return json(res, 403, { error: "forbidden" });
  fs.readFile(file, (err, data) => {
    if (err) return json(res, 404, { error: "not found" });
    res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream" });
    res.end(data);
  });
}

/* ---------------- router ---------------- */

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, cfg.publicBaseUrl);
  try {
    if (req.method === "POST" && url.pathname === "/api/bills") return await createBill(req, res);
    if (req.method === "GET" && url.pathname === "/api/config") {
      return json(res, 200, { provider: cfg.provider, label: active.adapter.label, mode: cfg.provider === "simulator" ? "simulator" : "sandbox" });
    }
    if (req.method === "GET" && url.pathname === "/api/ledger") return json(res, 200, store.ledgerSummary());
    if (req.method === "GET" && url.pathname.startsWith("/api/bill/")) {
      const bill = store.getBill(url.pathname.slice("/api/bill/".length));
      if (!bill) return json(res, 404, { error: "unknown bill" });
      return json(res, 200, { billCode: bill.billCode, status: bill.status, amountSen: bill.amountSen, petName: bill.petName, shelterId: bill.shelterId, shelterName: bill.shelterName, refno: bill.refno || null });
    }
    if (req.method === "POST" && url.pathname.startsWith("/api/callback/")) {
      return await handleCallback(url.pathname.slice("/api/callback/".length), req, res);
    }
    if (req.method === "GET" && url.pathname.startsWith("/return/")) {
      return await handleReturn(url.pathname.slice("/return/".length), req, res, url);
    }
    if (url.pathname.startsWith("/sim/pay/")) {
      const code = url.pathname.split("/")[3];
      return await handleSimPage(req, res, url, code, req.method);
    }
    if (req.method === "GET") return serveStatic(req, res, url);
    return json(res, 404, { error: "not found" });
  } catch (err) {
    console.error("[server]", err);
    return json(res, 500, { error: "internal error" });
  }
});

if (require.main === module) {
  server.listen(cfg.port, () => {
    console.log(`PawFund payments on ${cfg.publicBaseUrl}`);
    console.log(`Provider: ${active.adapter.label} (${cfg.provider})`);
    if (cfg.provider === "simulator") console.log("SIMULATOR MODE: no money moves. Set PAY_PROVIDER and keys to use a real sandbox.");
  });
}

module.exports = { server, createBill, creditIfValid };
