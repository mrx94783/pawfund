"use strict";
// End-to-end and adapter tests. No network: the simulator runs in-process, and the
// toyyibPay / Billplz adapters are pointed at a mock that replays their documented
// success and failure responses.

const http = require("http");
const crypto = require("crypto");
const path = require("path");
const fs = require("fs");

process.env.PAY_PROVIDER = "simulator";
process.env.DATA_DIR = fs.mkdtempSync("/tmp/pawfund-test-");
process.env.PUBLIC_BASE_URL = "http://127.0.0.1:8123";
process.env.PORT = "8123";

const cfg = require("../lib/config");
const { server } = require("../server");
const store = require("../lib/store");

let fails = 0;
const ok = (cond, msg, extra) => {
  console.log((cond ? "  PASS " : "  FAIL ") + msg + (cond || extra === undefined ? "" : "  -> " + JSON.stringify(extra)));
  if (!cond) fails++;
};

function listen(srv) { return new Promise((r) => srv.listen(0, "127.0.0.1", () => r(srv.address().port))); }
const base = (p) => `http://127.0.0.1:${server.address().port}${p}`;

async function jpost(url, body) {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
}
async function form(url, fields, headers = {}) {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", ...headers }, body: new URLSearchParams(fields).toString(), redirect: "manual" });
  return { status: r.status, text: await r.text(), location: r.headers.get("location") };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  cfg.publicBaseUrl = `http://127.0.0.1:${server.address().port}`;
  console.log(`server on ${server.address().port}\n`);

  console.log("A. simulator: create -> pay -> callback -> ledger");
  const b1 = await jpost(base("/api/bills"), { petId: "luna", petName: "Luna", amountSen: 35000, donorName: "Aisyah R." });
  ok(b1.status === 201 && /^PF[A-Z0-9]{8}$/.test(b1.body.billCode), "bill created with a code: " + (b1.body.billCode || JSON.stringify(b1.body)));
  ok(b1.body.shelter && b1.body.shelter.id === "R-DEMO-01", "bill carries the shelter: " + JSON.stringify(b1.body.shelter));

  const page = await fetch(base(`/sim/pay/${b1.body.billCode}`));
  const html = await page.text();
  ok(page.status === 200 && html.includes("350.00") && html.includes("NO MONEY MOVES"), "sandbox page shows the amount and the test banner");

  const paid = await form(base(`/sim/pay/${b1.body.billCode}`), { outcome: "success", bank: "MB2U0227" });
  ok(paid.status === 302 && /\/return\/simulator/.test(paid.location || ""), "payment redirects to the return URL: " + paid.location);
  await sleep(150);
  let led = await (await fetch(base("/api/ledger"))).json();
  ok(led.gifts === 1 && led.totalSen === 35000, "ledger has one gift of 35000 sen: " + JSON.stringify({ gifts: led.gifts, total: led.totalSen }));
  ok(led.shelters[0] && led.shelters[0].shelterId === "R-DEMO-01" && led.shelters[0].amountSen === 35000, "attributed to R-DEMO-01: " + JSON.stringify(led.shelters[0]));

  console.log("\nB. replay and tamper");
  const bill = store.getBill(b1.body.billCode);
  const sim = require("../providers/simulator");
  const good = { status: "1", order_id: bill.billCode, refno: "SIM1", amount: "350.00", billcode: bill.billCode };
  good.hash = sim.signCallback({ status: "1", orderId: bill.billCode, refno: "SIM1" });
  let r = await form(base("/api/callback/simulator"), good);
  ok(r.status === 200 && JSON.parse(r.text).credited === false, "replayed callback does not credit twice: " + r.text);
  led = await (await fetch(base("/api/ledger"))).json();
  ok(led.gifts === 1, "ledger still one gift");

  const bad = { ...good, hash: "0".repeat(32) };
  r = await form(base("/api/callback/simulator"), bad);
  ok(r.status === 400 && /bad_hash/.test(r.text), "bad signature rejected: " + r.text);

  const b2 = await jpost(base("/api/bills"), { petId: "rocky", petName: "Rocky", amountSen: 52500, donorName: "Wei" });
  const wrongAmount = { status: "1", order_id: b2.body.billCode, refno: "SIM2", amount: "1.00", billcode: b2.body.billCode };
  wrongAmount.hash = sim.signCallback({ status: "1", orderId: b2.body.billCode, refno: "SIM2" });
  r = await form(base("/api/callback/simulator"), wrongAmount);
  ok(r.status === 200 && /amount_mismatch/.test(r.text), "signed callback with the wrong amount is refused: " + r.text);
  led = await (await fetch(base("/api/ledger"))).json();
  ok(led.gifts === 1, "ledger unchanged after the mismatched amount");

  console.log("\nC. input validation");
  ok((await jpost(base("/api/bills"), { petId: "luna", amountSen: 50 })).status === 400, "RM0.50 rejected");
  ok((await jpost(base("/api/bills"), { petId: "luna", amountSen: 900000 })).status === 400, "RM9,000 rejected");
  ok((await jpost(base("/api/bills"), { petId: "luna", amountSen: "abc" })).status === 400, "non-numeric amount rejected");

  /* ---------- adapter tests against a mock provider ---------- */
  console.log("\nD. toyyibPay adapter against the documented contract");
  const mock = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const f = Object.fromEntries(new URLSearchParams(body));
      if (req.url === "/index.php/api/createBill") {
        if (f.userSecretKey === "bad-key") { res.writeHead(200, { "Content-Type": "text/html" }); return res.end("[KEY-DID-NOT-EXIST]"); }
        if (f.categoryCode === "bad-cat") { res.writeHead(200); return res.end(JSON.stringify({ status: "error", msg: "billName exceed limit. Max 30 length" })); }
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify([{ BillCode: "gcbhict9" }]));
      }
      if (req.url === "/index.php/api/getBillTransactions") {
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify([{ billpaymentStatus: "1", billpaymentAmount: "350.00", billpaymentInvoiceNo: "TP579311", billpaymentChannel: "FPX B2C", billPaymentDate: "19-12-2026 11:00:00" }]));
      }
      res.writeHead(404); res.end("[]");
    });
  });
  const mport = await listen(mock);
  cfg.toyyibpay.base = `http://127.0.0.1:${mport}`;
  cfg.toyyibpay.secretKey = "test-secret";
  cfg.toyyibpay.categoryCode = "cat123";
  const tp = require("../providers/toyyibpay");

  let out = await tp.createBill({ billCode: "PF1", billName: "PawFund Luna", billDescription: "Sponsorship for Luna", amountSen: 35000, returnUrl: "http://x/r", callbackUrl: "http://x/c", donorName: "Aisyah" });
  ok(out.billCode === "gcbhict9" && /gcbhict9$/.test(out.url), "createBill parses [{\"BillCode\"}] and builds the hosted URL: " + out.url);

  cfg.toyyibpay.secretKey = "bad-key";
  let threw = null;
  try { await tp.createBill({ billCode: "PF2", billName: "x", billDescription: "y", amountSen: 100, returnUrl: "", callbackUrl: "" }); } catch (e) { threw = e.message; }
  ok(threw && /KEY-DID-NOT-EXIST/.test(threw), "plain-text failure code surfaces as an error: " + threw);

  cfg.toyyibpay.secretKey = "test-secret";
  threw = null;
  cfg.toyyibpay.categoryCode = "bad-cat";
  try { await tp.createBill({ billCode: "PF3", billName: "x", billDescription: "y", amountSen: 100, returnUrl: "", callbackUrl: "" }); } catch (e) { threw = e.message; }
  cfg.toyyibpay.categoryCode = "cat123";
  ok(threw && /billName exceed limit/.test(threw), "JSON error body surfaces its msg: " + threw);

  const goodHash = tp.callbackHash({ status: "1", orderId: "PF1", refno: "TP1" }, "test-secret");
  let v = await tp.verifyCallback({ form: { status: "1", order_id: "PF1", refno: "TP1", billcode: "gcbhict9", amount: "350.00", hash: goodHash } });
  ok(v.ok && v.paid && v.amountSen === 35000, "callback hash verified, RM350.00 -> 35000 sen");
  v = await tp.verifyCallback({ form: { status: "1", order_id: "PF1", refno: "TP1", billcode: "gcbhict9", amount: "350.00", hash: "deadbeef" } });
  ok(!v.ok && v.reason === "bad_hash", "wrong hash rejected");

  const st = await tp.fetchStatus("gcbhict9");
  ok(st.paid && st.amountSen === 35000 && st.refno === "TP579311", "getBillTransactions parsed: " + JSON.stringify(st));

  console.log("\nE. Billplz adapter against the documented contract");
  const mock2 = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      if (req.url === "/api/v3/bills" && req.method === "POST") {
        if (req.headers.authorization !== "Basic " + Buffer.from("blz-key:").toString("base64")) { res.writeHead(401); return res.end('{"error":{"message":"unauthorized"}}'); }
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ id: "bill_abc", url: "https://billplz-sandbox.com/bills/bill_abc" }));
      }
      if (req.url === "/api/v3/bills/bill_abc") {
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ id: "bill_abc", paid: true, amount: 35000, transaction_id: "TX1", paid_at: "2026-12-19T11:00:00Z" }));
      }
      res.writeHead(404); res.end("{}");
    });
  });
  const mport2 = await listen(mock2);
  cfg.billplz.base = `http://127.0.0.1:${mport2}`;
  cfg.billplz.secretKey = "blz-key";
  cfg.billplz.collectionId = "col_1";
  cfg.billplz.xSignatureKey = "xsig";
  const bp = require("../providers/billplz");

  out = await bp.createBill({ billCode: "PF9", billName: "PawFund Luna", billDescription: "Sponsorship", amountSen: 35000, donorName: "Aisyah", donorEmail: "a@example.com", returnUrl: "http://x/r", callbackUrl: "http://x/c" });
  ok(out.billCode === "bill_abc" && /bills\/bill_abc$/.test(out.url), "createBill returns id and hosted URL");

  const rawBody = new URLSearchParams({ id: "bill_abc", paid: "true", amount: "35000", reference_1: "PF9", transaction_id: "TX1" }).toString();
  const sig = crypto.createHmac("sha256", "xsig").update(rawBody).digest("hex");
  v = await bp.verifyCallback({ rawBody, headers: { "x-signature": sig }, form: Object.fromEntries(new URLSearchParams(rawBody)) });
  ok(v.ok && v.paid && v.amountSen === 35000, "X-Signature callback verified");
  v = await bp.verifyCallback({ rawBody, headers: { "x-signature": "00" }, form: Object.fromEntries(new URLSearchParams(rawBody)) });
  ok(!v.ok && v.reason === "bad_signature", "tampered X-Signature rejected");

  const st2 = await bp.fetchStatus("bill_abc");
  ok(st2.paid && st2.amountSen === 35000, "bill status fetched and parsed");

  mock.close(); mock2.close(); server.close();
  console.log(fails === 0 ? "\nALL SERVER CHECKS PASSED" : `\n${fails} CHECK(S) FAILED`);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
