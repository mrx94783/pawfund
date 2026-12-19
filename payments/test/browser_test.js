"use strict";
// Drives the static page through the whole test-mode payment in headless Chrome over CDP.
// Verifies: bill created -> checkout page -> callback -> ledger credited once -> no double credit
// -> tampered callback rejected. Writes screenshots to payments/test/shots/.
const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const http = require("http");

const CHROME = process.env.CHROME || "google-chrome";
const SITE = path.join(__dirname, "..", "..", "docs");
const PORT = 8098;
const SHOTS = path.join(__dirname, "shots");
fs.mkdirSync(SHOTS, { recursive: true });

function serve() {
  const types = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json" };
  return http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split("?")[0]);
    if (p === "/") p = "/index.html";
    fs.readFile(path.join(SITE, p), (e, d) => {
      if (e) { res.writeHead(404); return res.end("nf"); }
      res.writeHead(200, { "Content-Type": types[path.extname(p)] || "application/octet-stream" });
      res.end(d);
    });
  }).listen(PORT);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function cdp(ws, method, params = {}) {
  const id = cdp.id = (cdp.id || 0) + 1;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timeout " + method)), 20000);
    const onMsg = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id === id) { clearTimeout(t); ws.removeEventListener("message", onMsg); resolve(m.result); }
    };
    ws.addEventListener("message", onMsg);
  });
}

async function evaluate(ws, expr) {
  const r = await cdp(ws, "Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails.exception && r.exceptionDetails.exception.description));
  return r.result.value;
}

async function shot(ws, name) {
  const r = await cdp(ws, "Page.captureScreenshot", { format: "png", captureBeyondViewport: true });
  fs.writeFileSync(path.join(SHOTS, name), Buffer.from(r.data, "base64"));
  console.log("  shot:", name);
}

async function waitFor(ws, expr, ms = 8000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { if (await evaluate(ws, expr)) return true; } catch (e) {}
    await sleep(120);
  }
  return false;
}

(async () => {
  const server = serve();
  const profile = fs.mkdtempSync("/tmp/chrome-");
  const chrome = spawn(CHROME, [
    "--headless=new", "--disable-gpu", "--no-sandbox", "--hide-scrollbars",
    "--remote-debugging-port=9223", "--user-data-dir=" + profile,
    "--window-size=1280,1400", "about:blank",
  ], { stdio: "ignore" });

  let ws, fails = 0;
  const check = (ok, msg) => { console.log((ok ? "  PASS " : "  FAIL ") + msg); if (!ok) fails++; };

  try {
    let target = null;
    for (let i = 0; i < 60 && !target; i++) {
      await sleep(250);
      try {
        const list = await (await fetch("http://127.0.0.1:9223/json/list")).json();
        target = list.find((t) => t.type === "page");
      } catch (e) {}
    }
    if (!target) throw new Error("chrome did not start");
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((r) => ws.addEventListener("open", r));
    await cdp(ws, "Page.enable");
    await cdp(ws, "Runtime.enable");

    console.log("1. load the page");
    await cdp(ws, "Page.navigate", { url: `http://127.0.0.1:${PORT}/index.html` });
    await waitFor(ws, "!!document.getElementById('payRail') && document.getElementById('payRail').textContent.length>20");
    check(await evaluate(ws, "document.getElementById('payRail').textContent.includes('simulated toyyibPay sandbox')"), "rail note rendered, labelled simulated");
    check(await evaluate(ws, "document.getElementById('payoutRows').textContent.includes('No test payments yet')"), "empty payouts table before any gift");
    await shot(ws, "1-sponsor-panel.png");

    console.log("2. create a bill and go to the payment page");
    await evaluate(ws, "document.getElementById('donor').value='Test donor A'");
    await evaluate(ws, "document.getElementById('pay').click()");
    await sleep(600);
    const url1 = await evaluate(ws, "location.pathname + location.search");
    check(/checkout\.html\?bill=PF/.test(url1), "redirected to the payment page with a bill code: " + url1);
    await waitFor(ws, "document.getElementById('payBtn') && document.getElementById('payBtn').textContent.indexOf('RM')>0");
    check(await evaluate(ws, "document.body.textContent.includes('NO MONEY MOVES')"), "checkout carries the test-mode banner");
    check(await evaluate(ws, "document.getElementById('to').textContent.includes('Demo shelter')"), "checkout names the shelter that will receive the money");
    await shot(ws, "2-checkout.png");

    console.log("3. pay and come back");
    await evaluate(ws, "document.getElementById('payBtn').click()");
    await sleep(900);
    const url2 = await evaluate(ws, "location.pathname + location.search");
    check(/index\.html\?bill=PF.*status_id=1/.test(url2), "returned to the site with the bill: " + url2);
    await waitFor(ws, "document.getElementById('receipt').style.display==='block'");
    const receipt = await evaluate(ws, "document.getElementById('receipt').textContent");
    check(/Test payment recorded/.test(receipt), "receipt says the test payment was recorded");
    check(/Demo shelter/.test(receipt), "receipt names the shelter");
    check(/signed callback verified/.test(receipt), "receipt says the callback verified");
    const ledger = await evaluate(ws, "JSON.parse(localStorage.getItem('pawfund_ledger')||'[]')");
    check(ledger.length === 1, "ledger has exactly one entry (" + ledger.length + ")");
    check(ledger[0] && ledger[0].shelterId === "R-DEMO-01" && ledger[0].amountSen === 35000, "entry attributed to R-DEMO-01 at 35000 sen: " + JSON.stringify(ledger[0] && { s: ledger[0].shelterId, a: ledger[0].amountSen }));
    const prog = await evaluate(ws, "document.getElementById('progressLine').textContent");
    check(/660/.test(prog), "pet progress reflects the gift: " + prog);
    const payouts = await evaluate(ws, "document.getElementById('payoutRows').textContent");
    check(/Demo shelter 1/.test(payouts) && /350\.00/.test(payouts), "payout table shows RM350.00 to Demo shelter 1");
    await shot(ws, "3-receipt-and-payouts.png");

    console.log("4. reload the same return URL: must not double credit");
    const billCode = await evaluate(ws, "new URLSearchParams(location.search).get('bill')");
    await cdp(ws, "Page.navigate", { url: `http://127.0.0.1:${PORT}/index.html?bill=${billCode}&status_id=1` });
    await waitFor(ws, "document.getElementById('receipt').style.display==='block'");
    const ledger2 = await evaluate(ws, "JSON.parse(localStorage.getItem('pawfund_ledger')||'[]')");
    check(ledger2.length === 1, "still one entry after replaying the return (" + ledger2.length + ")");
    check((await evaluate(ws, "document.getElementById('receipt').textContent")).includes("already recorded"), "replay is reported as already recorded");

    console.log("5. tamper with the callback signature: must not credit");
    await evaluate(ws, `(()=>{const c=JSON.parse(localStorage.getItem('pawfund_cb_${billCode}'));c.hash='0'.repeat(32);localStorage.setItem('pawfund_cb_${billCode}',JSON.stringify(c));localStorage.removeItem('pawfund_ledger');})()`);
    await cdp(ws, "Page.navigate", { url: `http://127.0.0.1:${PORT}/index.html?bill=${billCode}&status_id=1` });
    await waitFor(ws, "document.getElementById('receipt').style.display==='block'");
    const receipt3 = await evaluate(ws, "document.getElementById('receipt').textContent");
    const ledger3 = await evaluate(ws, "JSON.parse(localStorage.getItem('pawfund_ledger')||'[]')");
    check(/Not recorded/.test(receipt3) && /signature does not verify/.test(receipt3), "bad signature rejected: " + receipt3.slice(0, 90));
    check(ledger3.length === 0, "nothing credited after a tampered callback");
    await shot(ws, "4-tampered-rejected.png");

    console.log("6. a failed payment is not credited");
    await cdp(ws, "Page.navigate", { url: `http://127.0.0.1:${PORT}/index.html` });
    await waitFor(ws, "document.getElementById('payRail') && document.getElementById('payRail').textContent.length>20");
    await evaluate(ws, "document.getElementById('donor').value='Test donor B'");
    await evaluate(ws, "document.getElementById('pay').click()");
    await sleep(600);
    await waitFor(ws, "document.getElementById('failBtn')");
    await evaluate(ws, "document.getElementById('failBtn').click()");
    await sleep(900);
    const receipt4 = await evaluate(ws, "document.getElementById('receipt').textContent");
    const ledger4 = await evaluate(ws, "JSON.parse(localStorage.getItem('pawfund_ledger')||'[]')");
    check(/Not recorded/.test(receipt4) && /not successful/.test(receipt4), "declined payment reported, not credited: " + receipt4.slice(0, 90));
    check(ledger4.length === 0, "declined payment left the ledger empty");
    await shot(ws, "5-declined.png");

    console.log(fails === 0 ? "\nALL BROWSER CHECKS PASSED" : `\n${fails} CHECK(S) FAILED`);
    process.exitCode = fails ? 1 : 0;
  } catch (e) {
    console.error("ERROR", e);
    process.exitCode = 1;
  } finally {
    try { ws && ws.close(); } catch (e) {}
    chrome.kill("SIGKILL");
    server.close();
  }
})();
