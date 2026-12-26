// verdict.js — the Verdict Room page.
//
// The sale rendered as one live event. Two honest data sources,
// never mixed up:
//   LIVE reads — totalSold and the sale contract's USDT balance,
//     read from the contracts through the shared read pool
//     (window.SymphonyRead) as the page loads and every minute
//     after. Hero number, tier ladder, escrow and remaining all
//     come from these reads alone.
//   The event FEED — unique buyers, 24h sales, the hourly pace,
//     top referrers and the latest buyers come from
//     activity-data.json, the snapshot an off-site job rebuilds
//     from the sale's own events (browsers cannot scan logs
//     reliably — the market page's lesson). Until that feed
//     carries data, each feed-fed block shows a neutral warming-up
//     note instead of an invented number.
// Before the phase-2 deploy (config.js has no sale address) the
// whole dashboard stays dormant: the room states the opening date
// and shows the two endings — no zeros dressed up as data. A
// failed live read renders a visible error, never a silent blank.
(function () {
  const CFG = window.SYMPHONY_CONFIG || {};
  const T = (key, vars) => (window.t ? window.t(key, vars) : key);
  const $ = (id) => document.getElementById(id);
  const ZERO = "0x0000000000000000000000000000000000000000";
  const deployed = (a) => typeof a === "string" && /^0x[0-9a-fA-F]{40}$/.test(a) && a !== ZERO;
  const TOTAL = 5000;
  const TIER_CAPS = [1500, 3000, 500];

  const SALE_ABI = ["function totalSold() view returns (uint256)"];
  const USDT_ABI = ["function balanceOf(address) view returns (uint256)"];

  function groupInt(s) { return s.replace(/\B(?=(\d{3})+(?!\d))/g, ","); }
  function fmtInt(n) { return groupInt(String(n)); }
  // wei (18dp) -> "1,234.56" — at most 2 decimals, trailing zeros cut
  function fmtUsdt(wei) {
    const s = ethers.formatUnits(wei, 18);
    const [i, f = ""] = s.split(".");
    const frac = (f + "00").slice(0, 2).replace(/0+$/, "");
    return groupInt(i) + (frac ? "." + frac : "");
  }
  function disp(x) {
    if (!x) return "";
    if (x.name) return x.name.includes(".") ? x.name : x.name + ".ai";
    if (x.addr) return x.addr.slice(0, 6) + "…" + x.addr.slice(-4);
    return "";
  }
  function setStatus(txt) { const el = $("vrStatus"); if (el) el.textContent = txt || ""; }

  let live = null; // { sold:Number, escrowWei:BigInt }
  let feed = null; // parsed activity-data.json, or null

  // ---------- countdown to the verdict ----------
  function tick() {
    const el = $("vrCount");
    if (!el) return;
    const diff = CFG.SALE_END_TS - Math.floor(Date.now() / 1000);
    if (diff <= 0) { el.textContent = T("vr_count_over"); return; }
    const pad = (n) => String(n).padStart(2, "0");
    el.textContent =
      Math.floor(diff / 86400) + " " + T("vr_days") + " " +
      pad(Math.floor((diff % 86400) / 3600)) + ":" +
      pad(Math.floor((diff % 3600) / 60)) + ":" +
      pad(diff % 60);
  }

  // ---------- live reads ----------
  function renderLive() {
    if (!live) return;
    const sold = live.sold;
    $("vrSoldNum").textContent = fmtInt(sold);
    const pct = (sold / TOTAL) * 100;
    $("vrOpenedLine").textContent = T("vr_opened_line", { pct: pct.toFixed(1) });
    $("vrBar").style.width = pct.toFixed(1) + "%";
    $("vrStatEscrow").textContent = fmtUsdt(live.escrowWei) + " USDT";
    $("vrStatLeft").textContent = fmtInt(TOTAL - sold);
    // tier ladder, derived from totalSold alone
    let before = 0;
    TIER_CAPS.forEach((cap, i) => {
      const n = i + 1;
      const inTier = Math.max(0, Math.min(cap, sold - before));
      const full = inTier >= cap;
      const current = !full && sold >= before;
      const row = $("vrTier" + n);
      const chip = $("vrT" + n + "Chip");
      if (full) { chip.textContent = T("vr_sold_out"); chip.className = "chip paid"; }
      else if (current) { chip.textContent = T("vr_selling"); chip.className = "chip"; }
      else { chip.textContent = T("vr_locked"); chip.className = "chip verdict"; }
      if (row) row.classList.toggle("locked", !full && !current);
      $("vrT" + n + "Bar").style.width = ((inTier / cap) * 100).toFixed(1) + "%";
      let line = T("vr_tier_sold", { sold: fmtInt(inTier), cap: fmtInt(cap) });
      if (current) line += " · " + T("vr_tier_left", { n: fmtInt(cap - inTier) });
      if (!full && !current) line += " · " + T("vr_tier_opens");
      $("vrT" + n + "Line").textContent = line;
      before += cap;
    });
  }

  async function loadLive() {
    setStatus(T("vr_loading"));
    const ok = await window.SymphonyRead.attempt(async (p) => {
      const sale = new ethers.Contract(CFG.SALE_ADDRESS, SALE_ABI, p);
      const usdt = new ethers.Contract(CFG.USDT_ADDRESS, USDT_ABI, p);
      const [sold, bal] = await Promise.all([
        sale.totalSold(),
        usdt.balanceOf(CFG.SALE_ADDRESS),
      ]);
      live = { sold: Number(sold), escrowWei: bal };
    });
    if (ok) { renderLive(); renderFeed(); setStatus(""); }
    else setStatus(T("vr_error"));
  }

  // ---------- the event feed (activity-data.json) ----------
  function saleBuys() {
    if (!feed || !Array.isArray(feed.buys)) return [];
    return feed.buys.filter((b) => b && b.kind === "sale");
  }
  function tsOf(b) {
    let t = b.ts != null ? b.ts : (b.time != null ? b.time : b.timestamp);
    if (typeof t !== "number" || !isFinite(t)) return null;
    if (t > 1e12) t = Math.floor(t / 1000); // tolerate milliseconds
    return t;
  }
  function uniqueBuyers() {
    if (feed && feed.stats && typeof feed.stats.uniqueBuyers === "number") return feed.stats.uniqueBuyers;
    if (feed && typeof feed.uniqueBuyers === "number") return feed.uniqueBuyers;
    const buys = saleBuys();
    if (!buys.length) return null;
    const s = new Set(buys.map((b) => (b.addr || "").toLowerCase()).filter(Boolean));
    return s.size ? s.size : null;
  }
  function sold24h() {
    if (feed && feed.stats && typeof feed.stats.sold24h === "number") return feed.stats.sold24h;
    const buys = saleBuys();
    if (!buys.length || !buys.some((b) => tsOf(b) != null)) return null;
    const cut = Math.floor(Date.now() / 1000) - 86400;
    return buys.reduce((a, b) => a + (tsOf(b) != null && tsOf(b) >= cut ? (Number(b.n) || 1) : 0), 0);
  }
  function hourly() {
    if (feed && Array.isArray(feed.hourly) && feed.hourly.length === 24) {
      return feed.hourly.map((x) => Number(x) || 0);
    }
    const buys = saleBuys();
    if (!buys.length || !buys.some((b) => tsOf(b) != null)) return null;
    const now = Math.floor(Date.now() / 1000);
    const buckets = new Array(24).fill(0);
    for (const b of buys) {
      const t = tsOf(b);
      if (t == null) continue;
      const ago = Math.floor((now - t) / 3600);
      if (ago >= 0 && ago < 24) buckets[23 - ago] += Number(b.n) || 1;
    }
    return buckets;
  }
  function relTime(ts) {
    const s = Math.max(0, Math.floor(Date.now() / 1000) - ts);
    if (s < 3600) return T("vr_min_ago", { n: Math.max(1, Math.floor(s / 60)) });
    if (s < 86400) return T("vr_hr_ago", { n: Math.floor(s / 3600) });
    return T("vr_day_ago", { n: Math.floor(s / 86400) });
  }

  function renderFeed() {
    // stat cards fed by the event feed
    const ub = uniqueBuyers();
    const s24 = sold24h();
    if (ub != null) $("vrStatBuyers").textContent = fmtInt(ub);
    if (s24 != null) $("vrStat24h").textContent = fmtInt(s24);
    $("vrWarmStats").hidden = !(ub == null || s24 == null);
    // hourly pace
    const hrs = hourly();
    if (hrs) {
      $("vrPaceWrap").hidden = false;
      $("vrWarmPace").hidden = true;
      const max = Math.max(...hrs, 1);
      const g = $("vrSparkBars");
      g.innerHTML = "";
      hrs.forEach((v, i) => {
        const h = Math.max(2, Math.round((v / max) * 98));
        const r = document.createElementNS("http://www.w3.org/2000/svg", "rect");
        r.setAttribute("x", 3 + i * 30);
        r.setAttribute("y", 110 - h);
        r.setAttribute("width", 24);
        r.setAttribute("height", h);
        r.setAttribute("rx", 3);
        r.setAttribute("fill", "url(#vgrad)");
        g.appendChild(r);
      });
      const proj = $("vrPaceProj");
      if (s24 != null && s24 > 0 && live && live.sold < TOTAL) {
        const left = TOTAL - live.sold;
        proj.textContent = T("vr_pace_proj", {
          per: fmtInt(s24), left: fmtInt(left), days: Math.ceil(left / s24),
        });
      } else proj.textContent = "";
    } else {
      $("vrPaceWrap").hidden = true;
      $("vrWarmPace").hidden = false;
    }
    // top referrers
    const refs = feed && Array.isArray(feed.referrers) ? feed.referrers : [];
    const rows = [];
    for (const r of refs) {
      if (!r) continue;
      const passes = r.passes != null ? Number(r.passes)
        : (r.referred != null ? Number(r.referred)
        : (r.count != null ? Number(r.count) : null));
      const opus = r.opus != null ? Number(r.opus)
        : (r.accrued != null ? Number(r.accrued)
        : (passes != null ? passes * 5000 : null));
      if (passes == null && opus == null) continue;
      rows.push({ who: disp(r), passes, opus });
      if (rows.length >= 5) break;
    }
    if (rows.length) {
      $("vrRefWrap").hidden = false;
      $("vrWarmRef").hidden = true;
      $("vrRefBody").innerHTML = rows.map((r, i) =>
        "<tr><td>" + (i + 1) + "</td><td>" + r.who + "</td><td>" +
        (r.passes != null ? fmtInt(r.passes) : "—") + "</td><td>" +
        (r.opus != null ? fmtInt(r.opus) : "—") + "</td></tr>").join("");
    } else {
      $("vrRefWrap").hidden = true;
      $("vrWarmRef").hidden = false;
    }
    // latest buyers — buyers only, newest first as stored, max 5
    const buys = feed && Array.isArray(feed.buys) ? feed.buys.filter((b) => b) : [];
    if (buys.length) {
      $("vrWarmBuyers").hidden = true;
      $("vrBuyersList").innerHTML = buys.slice(0, 5).map((b) => {
        let line;
        if (b.kind === "sale") line = T("nt_buy_sale", { name: disp(b), n: b.n || 1 });
        else if (b.kind === "presale") line = T("nt_buy_presale", { name: disp(b) });
        else line = T("nt_buy_market", { name: disp(b) });
        const ts = tsOf(b);
        return '<div class="vr-buy-row"><span>' + line + "</span>" +
          (ts != null ? '<span class="t">' + relTime(ts) + "</span>" : "") + "</div>";
      }).join("");
    } else {
      $("vrBuyersList").innerHTML = "";
      $("vrWarmBuyers").hidden = false;
    }
  }

  async function loadFeed() {
    try {
      const res = await fetch("activity-data.json", { cache: "no-cache" });
      feed = res.ok ? await res.json() : null;
    } catch (e) { feed = null; }
    renderFeed();
  }

  // ---------- refunds (the failed ending) ----------
  // Contract truth (SymphonySale / SymphonyPass): outcome
  // 0=Undecided, 1=Graduated, 2=Failed. finalize() is
  // permissionless from the verdict moment; refund(tokenId)
  // burns one Pass and returns its paidOf in USDT, only while
  // outcome==Failed and before refundEnd() (verdict + 14 days),
  // holder only, no Agent ID required. The Pass contract has
  // no enumerable extension, so a wallet's Passes are found by
  // scanning ownerOf over 1..totalMinted (69 today, 5,000 max).
  const REFUND_SALE_ABI = [
    "function outcome() view returns (uint8)",
    "function refundEnd() view returns (uint256)",
    "function finalize() external",
    "function refund(uint256) external",
  ];
  const REFUND_PASS_ABI = [
    "function balanceOf(address) view returns (uint256)",
    "function totalMinted() view returns (uint256)",
    "function ownerOf(uint256) view returns (address)",
    "function paidOf(uint256) view returns (uint256)",
    "function tierOf(uint256) view returns (uint8)",
  ];
  let refundState = null; // { outcome:Number, refundEnd:Number }
  let refundAccount = null;
  let refundPasses = null; // [{ id, paidWei, tier }]
  let refundBusy = false;

  function setRefundStatus(txt) { const el = $("vrRefundStatus"); if (el) el.textContent = txt || ""; }
  function refundOpen() {
    return refundState && refundState.outcome === 2 &&
      Math.floor(Date.now() / 1000) <= refundState.refundEnd;
  }
  function fmtDateUtc(ts) {
    return new Date(ts * 1000).toISOString().replace("T", " ").slice(0, 16) + " UTC";
  }

  function renderRefund() {
    const stateEl = $("vrRefundState");
    const finBtn = $("vrFinalizeBtn");
    const connBtn = $("vrRefundConnect");
    if (!stateEl) return;
    const now = Math.floor(Date.now() / 1000);
    if (refundState) {
      if (refundState.outcome === 1) stateEl.textContent = T("vr_refund_graduated");
      else if (refundState.outcome === 2 && now <= refundState.refundEnd)
        stateEl.textContent = T("vr_refund_open", { date: fmtDateUtc(refundState.refundEnd) });
      else if (refundState.outcome === 2)
        stateEl.textContent = T("vr_refund_closed", { date: fmtDateUtc(refundState.refundEnd) });
      else if (now >= CFG.SALE_END_TS) stateEl.textContent = T("vr_refund_undecided");
      else stateEl.textContent = T("vr_refund_before");
      // finalize is offered only in the one state where the
      // contract accepts it: past the verdict, still undecided.
      if (finBtn) finBtn.hidden = !(refundState.outcome === 0 && now >= CFG.SALE_END_TS);
    }
    if (connBtn) connBtn.textContent = refundAccount
      ? T("vr_refund_connected", { addr: refundAccount.slice(0, 6) + "…" + refundAccount.slice(-4) })
      : T("btn_connect");
    const list = $("vrRefundList");
    if (!list) return;
    if (!refundAccount) { list.innerHTML = ""; return; }
    if (refundPasses === null) { list.innerHTML = '<p class="muted">' + T("vr_refund_loading") + "</p>"; return; }
    if (!refundPasses.length) { list.innerHTML = '<p class="muted">' + T("vr_refund_none") + "</p>"; return; }
    const open = refundOpen();
    list.innerHTML = refundPasses.map((p) =>
      '<div class="vr-refund-row"><span>' +
      T("vr_refund_pass", { id: p.id, tier: p.tier }) +
      ' · <span class="amt">' + fmtUsdt(p.paidWei) + " USDT</span></span>" +
      '<button type="button" data-refund-id="' + p.id + '"' +
      (open && !refundBusy ? "" : " disabled") + ">" +
      T(open ? "vr_refund_btn" : "vr_refund_btn_locked") + "</button></div>"
    ).join("");
    list.querySelectorAll("[data-refund-id]").forEach((b) => {
      b.addEventListener("click", () => doRefund(Number(b.getAttribute("data-refund-id"))));
    });
  }

  async function loadRefundState() {
    const ok = await window.SymphonyRead.attempt(async (p) => {
      const sale = new ethers.Contract(CFG.SALE_ADDRESS, REFUND_SALE_ABI, p);
      const [outcome, end] = await Promise.all([sale.outcome(), sale.refundEnd()]);
      refundState = { outcome: Number(outcome), refundEnd: Number(end) };
    });
    if (!ok && !refundState) setRefundStatus(T("vr_error"));
    renderRefund();
  }

  async function loadRefundPasses() {
    if (!refundAccount) return;
    refundPasses = null;
    renderRefund();
    const acct = refundAccount.toLowerCase();
    const found = [];
    const ok = await window.SymphonyRead.attempt(async (p) => {
      const pass = new ethers.Contract(CFG.PASS_ADDRESS, REFUND_PASS_ABI, p);
      const [bal, minted] = await Promise.all([pass.balanceOf(refundAccount), pass.totalMinted()]);
      if (Number(bal) === 0) { refundPasses = []; return; }
      const total = Number(minted);
      const ids = [];
      for (let start = 1; start <= total; start += 100) {
        const batch = [];
        for (let id = start; id < Math.min(start + 100, total + 1); id++) {
          batch.push(pass.ownerOf(id).then((o) => ({ id, o })).catch(() => null));
        }
        for (const r of await Promise.all(batch)) {
          if (r && r.o.toLowerCase() === acct) ids.push(r.id);
        }
        if (ids.length >= Number(bal)) break;
      }
      for (const id of ids) {
        const [paid, tier] = await Promise.all([pass.paidOf(id), pass.tierOf(id)]);
        found.push({ id, paidWei: paid, tier: Number(tier) });
      }
      refundPasses = found;
    });
    if (!ok) { refundPasses = []; setRefundStatus(T("vr_error")); }
    renderRefund();
  }

  function showWalletLinks() {
    // No injected wallet (a plain phone browser): tappable deep
    // links into wallet apps, never a QR the same phone cannot scan.
    const wrap = $("vrWalletLinks");
    if (!wrap) return;
    const here = location.href;
    const hostPath = location.host + location.pathname;
    $("vrLinkBinance").href = "https://app.binance.com/en/download";
    $("vrLinkMetamask").href = "https://metamask.app.link/dapp/" + hostPath;
    $("vrLinkTrust").href = "https://link.trustwallet.com/open_url?coin_id=20000714&url=" + encodeURIComponent(here);
    wrap.hidden = false;
  }

  async function signerOrReport() {
    const w = await window.SymphonyWallet.provider();
    if (w.error === "no_wallet") { setRefundStatus(T("w_no_wallet")); showWalletLinks(); return null; }
    if (w.error === "switch") { setRefundStatus(T("w_switch_chain")); return null; }
    const signer = await w.provider.getSigner();
    return { signer, account: await signer.getAddress() };
  }

  async function connectRefund() {
    try {
      const s = await signerOrReport();
      if (!s) return;
      refundAccount = s.account;
      setRefundStatus("");
      renderRefund();
      await loadRefundPasses();
    } catch (e) {
      setRefundStatus(T("w_error", { msg: String((e && (e.shortMessage || e.message)) || e).slice(0, 220) }));
    }
  }

  async function doFinalize() {
    if (refundBusy) return;
    refundBusy = true;
    try {
      const s = await signerOrReport();
      if (!s) return;
      const sale = new ethers.Contract(CFG.SALE_ADDRESS, REFUND_SALE_ABI, s.signer);
      setRefundStatus(T("vr_finalize_sending"));
      const tx = await sale.finalize();
      setRefundStatus(T("vr_tx_waiting", { hash: tx.hash.slice(0, 10) + "…" }));
      await tx.wait();
      setRefundStatus(T("vr_finalize_done"));
      await loadRefundState();
      if (refundAccount) await loadRefundPasses();
    } catch (e) {
      setRefundStatus(T("w_error", { msg: String((e && (e.shortMessage || e.message)) || e).slice(0, 220) }));
    } finally { refundBusy = false; renderRefund(); }
  }

  async function doRefund(id) {
    if (refundBusy || !refundOpen()) return;
    const p = (refundPasses || []).find((x) => x.id === id);
    if (!p) return;
    // The amount and the burn are stated before anything is signed.
    if (!window.confirm(T("vr_refund_confirm", { id, amt: fmtUsdt(p.paidWei) }))) return;
    refundBusy = true;
    renderRefund();
    try {
      const s = await signerOrReport();
      if (!s) return;
      if (s.account.toLowerCase() !== refundAccount.toLowerCase()) {
        refundAccount = s.account;
        await loadRefundPasses();
        setRefundStatus(T("vr_refund_account_changed"));
        return;
      }
      const sale = new ethers.Contract(CFG.SALE_ADDRESS, REFUND_SALE_ABI, s.signer);
      setRefundStatus(T("vr_refund_sending", { id }));
      const tx = await sale.refund(id);
      setRefundStatus(T("vr_tx_waiting", { hash: tx.hash.slice(0, 10) + "…" }));
      await tx.wait();
      setRefundStatus(T("vr_refund_done", { id, amt: fmtUsdt(p.paidWei) }));
      await loadRefundPasses();
    } catch (e) {
      setRefundStatus(T("w_error", { msg: String((e && (e.shortMessage || e.message)) || e).slice(0, 220) }));
    } finally { refundBusy = false; renderRefund(); }
  }

  // ---------- boot ----------
  if (!deployed(CFG.SALE_ADDRESS)) {
    // Pre-deploy: the dormant state. No reads, no invented numbers —
    // the two endings below are the whole page until 6 Dec.
    $("vrDormant").hidden = false;
    return;
  }
  $("vrDash").hidden = false;
  $("vrDashMore").hidden = false;
  tick();
  setInterval(tick, 1000);
  loadLive();
  loadFeed();
  loadRefundState();
  const connBtn = $("vrRefundConnect");
  if (connBtn) connBtn.addEventListener("click", connectRefund);
  const finBtn = $("vrFinalizeBtn");
  if (finBtn) finBtn.addEventListener("click", doFinalize);
  setInterval(() => { loadLive(); loadFeed(); loadRefundState(); }, 60000);
  document.addEventListener("symphony-lang-changed", () => {
    tick();
    renderLive();
    renderFeed();
    renderRefund();
  });
})();
