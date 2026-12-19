/* PawFund payment rail - client half.
 *
 * Test mode (default, and what the live page runs) executes the whole sequence locally:
 *   create bill -> hosted test-payment page -> signed callback -> verification -> ledger.
 * It is labelled test mode everywhere and moves no money. The provider page and its
 * signature are a local simulator of toyyibPay's documented sandbox protocol, so the
 * verification code below is the same code the service runs against a real key.
 *
 * Live mode posts the identical request to the payment service (payments/server.js),
 * which creates a real bill at the provider and returns the hosted page URL.
 */
(function () {
  "use strict";

  var CFG = window.PAWPAY_CONFIG || { mode: "simulator", apiBase: "" };
  var SIM_SECRET = "sim-secret-not-a-real-key"; // simulator only: not a credential, not a secret

  var SHELTERS = {
    "R-DEMO-01": "Demo shelter 1 - Kuala Lumpur",
    "R-DEMO-02": "Demo shelter 2 - Selangor",
    "R-DEMO-03": "Demo shelter 3 - Penang",
    "R-DEMO-04": "Demo shelter 4 - Johor"
  };
  var PET_SHELTER = { luna: "R-DEMO-01", milo: "R-DEMO-02", bella: "R-DEMO-03", oreo: "R-DEMO-01",
                      rocky: "R-DEMO-02", suri: "R-DEMO-03", coco: "R-DEMO-04", tiger: "R-DEMO-04" };

  /* ---------- MD5, for toyyibPay's documented callback hash ---------- */
  function md5(str) {
    function add32(a, b) { return (a + b) & 0xFFFFFFFF; }
    function cmn(q, a, b, x, s, t) { a = add32(add32(a, q), add32(x, t)); return add32((a << s) | (a >>> (32 - s)), b); }
    function ff(a, b, c, d, x, s, t) { return cmn((b & c) | (~b & d), a, b, x, s, t); }
    function gg(a, b, c, d, x, s, t) { return cmn((b & d) | (c & ~d), a, b, x, s, t); }
    function hh(a, b, c, d, x, s, t) { return cmn(b ^ c ^ d, a, b, x, s, t); }
    function ii(a, b, c, d, x, s, t) { return cmn(c ^ (b | ~d), a, b, x, s, t); }
    function blk(s) {
      var b = [], i;
      for (i = 0; i < 64; i += 4) {
        b[i >> 2] = s.charCodeAt(i) + (s.charCodeAt(i + 1) << 8) + (s.charCodeAt(i + 2) << 16) + (s.charCodeAt(i + 3) << 24);
      }
      return b;
    }
    function cycle(st, x) {
      var a = st[0], b = st[1], c = st[2], d = st[3];
      a = ff(a, b, c, d, x[0], 7, -680876936); d = ff(d, a, b, c, x[1], 12, -389564586);
      c = ff(c, d, a, b, x[2], 17, 606105819); b = ff(b, c, d, a, x[3], 22, -1044525330);
      a = ff(a, b, c, d, x[4], 7, -176418897); d = ff(d, a, b, c, x[5], 12, 1200080426);
      c = ff(c, d, a, b, x[6], 17, -1473231341); b = ff(b, c, d, a, x[7], 22, -45705983);
      a = ff(a, b, c, d, x[8], 7, 1770035416); d = ff(d, a, b, c, x[9], 12, -1958414417);
      c = ff(c, d, a, b, x[10], 17, -42063); b = ff(b, c, d, a, x[11], 22, -1990404162);
      a = ff(a, b, c, d, x[12], 7, 1804603682); d = ff(d, a, b, c, x[13], 12, -40341101);
      c = ff(c, d, a, b, x[14], 17, -1502002290); b = ff(b, c, d, a, x[15], 22, 1236535329);
      a = gg(a, b, c, d, x[1], 5, -165796510); d = gg(d, a, b, c, x[6], 9, -1069501632);
      c = gg(c, d, a, b, x[11], 14, 643717713); b = gg(b, c, d, a, x[0], 20, -373897302);
      a = gg(a, b, c, d, x[5], 5, -701558691); d = gg(d, a, b, c, x[10], 9, 38016083);
      c = gg(c, d, a, b, x[15], 14, -660478335); b = gg(b, c, d, a, x[4], 20, -405537848);
      a = gg(a, b, c, d, x[9], 5, 568446438); d = gg(d, a, b, c, x[14], 9, -1019803690);
      c = gg(c, d, a, b, x[3], 14, -187363961); b = gg(b, c, d, a, x[8], 20, 1163531501);
      a = gg(a, b, c, d, x[13], 5, -1444681467); d = gg(d, a, b, c, x[2], 9, -51403784);
      c = gg(c, d, a, b, x[7], 14, 1735328473); b = gg(b, c, d, a, x[12], 20, -1926607734);
      a = hh(a, b, c, d, x[5], 4, -378558); d = hh(d, a, b, c, x[8], 11, -2022574463);
      c = hh(c, d, a, b, x[11], 16, 1839030562); b = hh(b, c, d, a, x[14], 23, -35309556);
      a = hh(a, b, c, d, x[1], 4, -1530992060); d = hh(d, a, b, c, x[4], 11, 1272893353);
      c = hh(c, d, a, b, x[7], 16, -155497632); b = hh(b, c, d, a, x[10], 23, -1094730640);
      a = hh(a, b, c, d, x[13], 4, 681279174); d = hh(d, a, b, c, x[0], 11, -358537222);
      c = hh(c, d, a, b, x[3], 16, -722521979); b = hh(b, c, d, a, x[6], 23, 76029189);
      a = hh(a, b, c, d, x[9], 4, -640364487); d = hh(d, a, b, c, x[12], 11, -421815835);
      c = hh(c, d, a, b, x[15], 16, 530742520); b = hh(b, c, d, a, x[2], 23, -995338651);
      a = ii(a, b, c, d, x[0], 6, -198630844); d = ii(d, a, b, c, x[7], 10, 1126891415);
      c = ii(c, d, a, b, x[14], 15, -1416354905); b = ii(b, c, d, a, x[5], 21, -57434055);
      a = ii(a, b, c, d, x[12], 6, 1700485571); d = ii(d, a, b, c, x[3], 10, -1894986606);
      c = ii(c, d, a, b, x[10], 15, -1051523); b = ii(b, c, d, a, x[1], 21, -2054922799);
      a = ii(a, b, c, d, x[8], 6, 1873313359); d = ii(d, a, b, c, x[15], 10, -30611744);
      c = ii(c, d, a, b, x[6], 15, -1560198380); b = ii(b, c, d, a, x[13], 21, 1309151649);
      a = ii(a, b, c, d, x[4], 6, -145523070); d = ii(d, a, b, c, x[11], 10, -1120210379);
      c = ii(c, d, a, b, x[2], 15, 718787259); b = ii(b, c, d, a, x[9], 21, -343485551);
      st[0] = add32(a, st[0]); st[1] = add32(b, st[1]); st[2] = add32(c, st[2]); st[3] = add32(d, st[3]);
    }
    var s = unescape(encodeURIComponent(str)), n = s.length, i;
    var state = [1732584193, -271733879, -1732584194, 271733878];
    for (i = 64; i <= s.length; i += 64) cycle(state, blk(s.substring(i - 64, i)));
    s = s.substring(i - 64);
    var tail = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (i = 0; i < s.length; i++) tail[i >> 2] |= s.charCodeAt(i) << ((i % 4) << 3);
    tail[i >> 2] |= 0x80 << ((i % 4) << 3);
    if (i > 55) { cycle(state, tail); for (i = 0; i < 16; i++) tail[i] = 0; }
    tail[14] = n * 8;
    cycle(state, tail);
    var hex = "", j, k;
    for (j = 0; j < 4; j++) {
      for (k = 0; k < 4; k++) hex += ("0" + ((state[j] >> (k * 8)) & 0xFF).toString(16)).slice(-2);
    }
    return hex;
  }

  /* ---------- storage ---------- */
  function read(key, dflt) { try { return JSON.parse(localStorage.getItem(key)) || dflt; } catch (e) { return dflt; } }
  function write(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) {} }

  function billCode() {
    var a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789", s = "PF", i;
    var r = crypto.getRandomValues(new Uint8Array(8));
    for (i = 0; i < 8; i++) s += a[r[i] % a.length];
    return s;
  }
  function shelterFor(petId) {
    var id = PET_SHELTER[petId] || "R-DEMO-01";
    return { id: id, name: SHELTERS[id] };
  }

  function bills() { return read("pawfund_bills", {}); }
  function saveBill(b) { var all = bills(); all[b.billCode] = b; write("pawfund_bills", all); }
  function getBill(code) { return bills()[code] || null; }

  function ledger() { return read("pawfund_ledger", []); }
  function isCredited(code) { return ledger().some(function (e) { return e.billCode === code; }); }
  function credit(entry) {
    if (isCredited(entry.billCode)) return false;
    var all = ledger(); all.push(entry); write("pawfund_ledger", all); return true;
  }

  /* ---------- creating a bill ---------- */
  function start(opts) {
    var pet = opts.pet, amountSen = opts.amountSen, donor = opts.donor || "Anonymous donor";
    var alertEl = document.getElementById("payAlert");
    function fail(msg) { if (alertEl) { alertEl.textContent = msg; alertEl.style.display = "block"; } }

    if (!amountSen || amountSen < 100) return fail("Pick an amount of at least RM1.");
    if (pet.target && pet.raised >= pet.target) return fail(pet.name + " is already fully funded in this demo. Pick another pet.");
    var capKey = "pawfund_cap_" + pet.id;
    var started = Number(sessionStorage.getItem(capKey) || 0);
    if (started >= 5) return fail("Limit reached: 5 test sponsorships per pet per session. Reload the page to start a fresh session.");
    var recent = read("pawfund_recent", {});
    var key = pet.id + "|" + donor.toLowerCase();
    if (recent[key] && Date.now() - recent[key] < 10 * 60 * 1000) {
      return fail("Duplicate sponsorship: " + donor + " already sponsored " + pet.name + " in the last 10 minutes.");
    }

    if (CFG.mode === "live") {
      fetch(CFG.apiBase + "/api/bills", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ petId: pet.id, petName: pet.name, amountSen: amountSen, donorName: donor })
      }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
        .then(function (res) {
          if (!res.ok) return fail(res.j.error || "Could not create the payment.");
          saveBill({ billCode: res.j.billCode, provider: CFG.provider || "live", petId: pet.id, petName: pet.name,
                     shelterId: res.j.shelter.id, shelterName: res.j.shelter.name, amountSen: amountSen,
                     donorName: donor, createdAt: new Date().toISOString(), status: "created" });
          recent[key] = Date.now(); write("pawfund_recent", recent);
          location.href = res.j.url;
        }).catch(function () { fail("Could not reach the payment service."); });
      return;
    }

    var sh = shelterFor(pet.id);
    var b = {
      billCode: billCode(), provider: "simulator", petId: pet.id, petName: pet.name,
      shelterId: sh.id, shelterName: sh.name, amountSen: amountSen, donorName: donor,
      createdAt: new Date().toISOString(), status: "created"
    };
    saveBill(b);
    try { sessionStorage.setItem(capKey, String(started + 1)); } catch (e) {}
    recent[key] = Date.now(); write("pawfund_recent", recent);
    location.href = "checkout.html?bill=" + encodeURIComponent(b.billCode);
  }

  /* ---------- coming back from the payment page ---------- */
  function onModelReady() {
    var q = new URLSearchParams(location.search);
    var code = q.get("bill");
    if (code) verifyReturn(code, q.get("status_id"));

    renderPayouts();

    var cfgEl = document.getElementById("payRail");
    if (cfgEl) {
      cfgEl.innerHTML = CFG.mode === "live"
        ? "Payment service connected. The provider's hosted page handles the payment and the server records it."
        : "Test mode: the next page is a <b>simulated toyyibPay sandbox</b>. No money moves and no card or bank login is asked for. " +
          "It runs the same bill &rarr; hosted page &rarr; signed callback &rarr; ledger sequence the live rail runs, and the result below is a recorded test transaction.";
    }
  }

  function verifyReturn(code, statusId) {
    var box = document.getElementById("receipt");
    var bill = getBill(code);
    if (!box) return;
    if (!bill) { box.style.display = "block"; box.textContent = "Unknown bill " + code + ". Nothing was recorded."; return; }
    var cb = read("pawfund_cb_" + code, null);
    var problems = [];
    if (!cb) problems.push("no callback received for this bill");
    else {
      if (String(cb.order_id) !== String(code)) problems.push("callback references a different bill");
      var expected = md5(SIM_SECRET + String(cb.status) + String(cb.order_id) + String(cb.refno) + "ok");
      if (expected !== String(cb.hash)) problems.push("callback signature does not verify");
      if (String(cb.status) !== "1") problems.push("the payment was not successful");
      if (Math.round(Number(cb.amount) * 100) !== bill.amountSen) problems.push("the amount paid does not match the bill");
    }
    if (problems.length) {
      box.style.display = "block";
      box.innerHTML = "<b>Not recorded.</b> " + problems.join("; ") + ".";
      return;
    }
    var fresh = credit({
      billCode: bill.billCode, provider: "simulator (test)", refno: cb.refno, amountSen: bill.amountSen,
      currency: "MYR", shelterId: bill.shelterId, shelterName: bill.shelterName,
      petId: bill.petId, petName: bill.petName, donorName: bill.donorName,
      channel: "FPX (simulated)", paidAt: cb.transaction_time || new Date().toISOString(),
      source: "return"
    });
    var pet = (window.PETS || []).filter(function (p) { return p.id === bill.petId; })[0];
    if (pet && fresh) { pet.raised = Math.min(pet.target, pet.raised + bill.amountSen / 100); if (window.render) render(); }
    box.style.display = "block";
    box.innerHTML =
      "<b>Test payment recorded" + (fresh ? "" : " (already recorded earlier, not counted twice)") + ".</b><br/>" +
      "RM " + (bill.amountSen / 100).toFixed(2) + " from " + escapeHtml(bill.donorName) + " to <b>" + escapeHtml(bill.shelterName) + "</b> for " + escapeHtml(bill.petName) + ".<br/>" +
      "Bill <code>" + bill.billCode + "</code> &middot; provider ref <code>" + escapeHtml(cb.refno) + "</code> &middot; signed callback verified.<br/>" +
      "<span class=\"meta\">Simulated: no money moved. The provider page was our sandbox simulator of toyyibPay's documented API.</span>";
  }

  function escapeHtml(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c];
    });
  }

  /* ---------- shelter payouts ---------- */
  function renderPayouts() {
    var body = document.getElementById("payoutRows");
    if (!body) return;
    var rows = {}, total = 0;
    ledger().forEach(function (e) {
      var r = rows[e.shelterId] || (rows[e.shelterId] = { name: e.shelterName, sen: 0, n: 0 });
      r.sen += e.amountSen; r.n += 1; total += e.amountSen;
    });
    var list = Object.keys(rows).map(function (k) { return rows[k]; }).sort(function (a, b) { return b.sen - a.sen; });
    body.innerHTML = list.length
      ? list.map(function (r) {
          return "<tr><td>" + escapeHtml(r.name) + "</td><td>" + r.n + "</td><td><b>RM " + (r.sen / 100).toFixed(2) + "</b></td></tr>";
        }).join("")
      : "<tr><td colspan=\"3\" class=\"meta\">No test payments yet. Sponsor a pet above and the row appears here.</td></tr>";
    var note = document.getElementById("payoutNote");
    if (note) {
      note.innerHTML = list.length
        ? "Total recorded in this browser: <b>RM " + (total / 100).toFixed(2) + "</b> across " + list.length +
          " shelter" + (list.length === 1 ? "" : "s") + ". Test mode, simulated provider."
        : "Test mode, simulated provider. Each row is a bill that was created, paid and verified.";
    }
  }

  window.PawPay = { start: start, onModelReady: onModelReady, ledger: ledger, config: CFG, md5: md5 };
})();
