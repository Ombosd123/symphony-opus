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

  // ---------- boot ----------
  if (!deployed(CFG.SALE_ADDRESS)) {
    // Pre-deploy: the dormant state. No reads, no invented numbers —
    // the two endings below are the whole page until 7 Dec.
    $("vrDormant").hidden = false;
    return;
  }
  $("vrDash").hidden = false;
  $("vrDashMore").hidden = false;
  tick();
  setInterval(tick, 1000);
  loadLive();
  loadFeed();
  setInterval(() => { loadLive(); loadFeed(); }, 60000);
  document.addEventListener("symphony-lang-changed", () => {
    tick();
    renderLive();
    renderFeed();
  });
})();
