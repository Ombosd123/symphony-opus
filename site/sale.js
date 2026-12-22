// sale.js — SYMPHONY primary sale + direct presale UI (phase 2).
//
// Both sections stay in their published info-only state until the
// phase-2 addresses are filled in config.js (deploy day, 6 Dec
// 2026). Filling an address alone can never sell anything early:
// the sale widget offers purchases only when the chain time is at
// or past SALE_OPEN_TS and the sale contract has not been decided,
// and the presale widget only when OpusPresale.isOpen() is true
// (Tier 1 sold out, before the verdict, allocation left).
//
// Everything rendered here comes from live on-chain reads — no
// local or sample numbers. A failed read surfaces as a visible
// error line (the lesson of the 29 Nov 2026 market finding: a
// silent empty state is a bug), never as a quiet "—".
//
// Purchase rules are enforced by the contracts; the UI mirrors
// them so a buyer hears about a problem BEFORE signing anything:
//   - Agent ID required (registry balanceOf > 0).
//   - First 24h from openedAt: Prelude registrants only. The
//     window starts with the first purchase (buy() opens the sale
//     itself), so a first-ever buyer must be a registrant too.
//   - At most 10 primary Passes per wallet; the price of every
//     Pass is its tier at its sale position (tierFor): positions
//     1–1,500 = 1 USDT, 1,501–4,500 = 1.5 USDT, 4,501–5,000 = 2
//     USDT — a single purchase can straddle a tier boundary and
//     is priced per Pass, exactly like the contract's loop.
//   - Referral: ?ref=<address> is credited only if that address
//     already holds a Pass (checked here; an ineligible referrer
//     never blocks the purchase — the buy simply goes without).
//   - USDT is approved for the EXACT purchase total, never more.
//   - Presale: whole USDT amounts, 50 USDT per-wallet cap across
//     all purchases, REST lands automatically at buy time.
(function () {
  const CFG = window.SYMPHONY_CONFIG || {};
  const T = (key, vars) => window.t(key, vars);
  const ZERO = "0x0000000000000000000000000000000000000000";
  const deployed = (a) => typeof a === "string" && /^0x[0-9a-fA-F]{40}$/.test(a) && a !== ZERO;

  const TOTAL = 5000;
  const T1_END = 1500;
  const T2_END = 4500;
  const MAX_PER_WALLET = 10;
  const PRELUDE_WINDOW_S = 86400;
  const PRESALE_CAP_USDT = 50;
  const PRESALE_OPUS_PER_USDT = 10000;

  const SALE_ABI = [
    "function totalSold() view returns (uint256)",
    "function openedAt() view returns (uint256)",
    "function primaryPurchases(address) view returns (uint256)",
    "function graduated() view returns (bool)",
    "function failed() view returns (bool)",
    "function buy(uint256,address) external",
  ];
  const PASS_ABI = ["function balanceOf(address) view returns (uint256)"];
  const PRESALE_ABI = [
    "function isOpen() view returns (bool)",
    "function contributionOf(address) view returns (uint256)",
    "function opusOwedOf(address) view returns (uint256)",
    "function buy(uint256) external",
  ];
  const USDT_ABI = [
    "function balanceOf(address) view returns (uint256)",
    "function allowance(address,address) view returns (uint256)",
    "function approve(address,uint256) returns (bool)",
  ];
  const REGISTRY_ABI = ["function balanceOf(address) view returns (uint256)"];
  const PRELUDE_ABI = ["function isRegistered(address) view returns (bool)"];

  const $ = (id) => document.getElementById(id);
  const state = {
    loaded: false, loadError: false,
    totalSold: 0, openedAt: 0, graduated: false, failed: false,
    bought: 0, passHeld: 0,
    psLoaded: false, psLoadError: false, psOpen: false,
    psContributedWei: 0n, psOwed: 0,
  };

  // ?ref=<address> — the same parsing rule as app.js: a valid,
  // non-zero address or nothing.
  const REF_PARAM = (() => {
    try {
      const r = new URLSearchParams(location.search).get("ref");
      if (r && typeof ethers !== "undefined" && ethers.isAddress(r) && r.toLowerCase() !== ZERO) {
        try { sessionStorage.setItem("symphony-ref", r); } catch (e) { /* storage unavailable */ }
        return r;
      }
      // Split-site stickiness, same rule as app.js: a referral
      // that arrived on any page is kept for the session.
      const s = sessionStorage.getItem("symphony-ref");
      if (s && typeof ethers !== "undefined" && ethers.isAddress(s) && s.toLowerCase() !== ZERO) return s;
    } catch (e) { /* malformed URL — no referral */ }
    return null;
  })();

  // ---- money helpers (BigInt wei throughout; USDT has 18 dp) ----
  function tierOfPosition(pos) { return pos <= T1_END ? 1 : pos <= T2_END ? 2 : 3; }
  function priceWeiOfTier(tier) {
    if (tier === 1) return 10n ** 18n;
    if (tier === 2) return 15n * 10n ** 17n;
    return 2n * 10n ** 18n;
  }
  function costWei(sold, count) {
    let total = 0n;
    for (let i = 0; i < count; i++) total += priceWeiOfTier(tierOfPosition(sold + 1 + i));
    return total;
  }
  function fmtWei(wei) { // "1", "1.5", "3.5" — no trailing zeros
    const s = ethers.formatUnits(wei, 18);
    return s.includes(".") ? s.replace(/0+$/, "").replace(/\.$/, "") : s;
  }
  function fmtInt(n) { return Number(n).toLocaleString("en-US"); }
  function fmtTimeUtc(ts) {
    return new Date(ts * 1000).toISOString().replace("T", " ").slice(0, 16) + " UTC";
  }
  function shortAddr(a) { return a.slice(0, 6) + "…" + a.slice(-4); }
  function nowS() { return Math.floor(Date.now() / 1000); }

  // The page's main wallet connection lives in app.js (top-level
  // `account`). Read it opportunistically for display purposes;
  // purchases always acquire their own signer, like market.js.
  function pageAccount() {
    try { return (typeof account !== "undefined" && account) ? account : null; }
    catch (e) { return null; }
  }

  function setStatus(id, txt) { const el = $(id); if (el) el.textContent = txt; }
  function errText(e) {
    const msg = (e && (e.shortMessage || e.message)) || "Transaction failed";
    return T("w_error", { msg: String(msg).slice(0, 220) });
  }

  async function signerOnBsc(statusId) {
    // Via window.SymphonyWallet (config.js): tolerates a broken
    // eth_chainId answer (Binance in-app browser — Issue #3) and
    // never runs ethers chain detection against it.
    const w = await window.SymphonyWallet.provider();
    if (w.error === "no_wallet") { setStatus(statusId, T("w_no_wallet")); return null; }
    if (w.error === "switch") { setStatus(statusId, T("w_switch_chain")); return null; }
    const bp = w.provider;
    const signer = await bp.getSigner();
    return { provider: bp, signer, account: await signer.getAddress() };
  }

  // ================= primary sale =================
  async function refreshSale() {
    if (!deployed(CFG.SALE_ADDRESS) || typeof ethers === "undefined") return;
    // Failover across the read pool (window.SymphonyRead): the
    // visible load error below now means every endpoint failed,
    // not just the first one tried.
    const okRead = await window.SymphonyRead.attempt(async (rpc) => {
      const sale = new ethers.Contract(CFG.SALE_ADDRESS, SALE_ABI, rpc);
      const [sold, opened, grad, fail] = await Promise.all([
        sale.totalSold(), sale.openedAt(), sale.graduated(), sale.failed(),
      ]);
      state.totalSold = Number(sold);
      state.openedAt = Number(opened);
      state.graduated = grad;
      state.failed = fail;
      state.loaded = true;
      const acct = pageAccount();
      if (acct) {
        try {
          state.bought = Number(await sale.primaryPurchases(acct));
          if (deployed(CFG.PASS_ADDRESS)) {
            const pass = new ethers.Contract(CFG.PASS_ADDRESS, PASS_ABI, rpc);
            state.passHeld = Number(await pass.balanceOf(acct));
          }
        } catch (e) { /* display only — the buy flow re-reads everything */ }
      }
    });
    state.loadError = !okRead;
    renderSale();
    renderBounty();
  }

  function salePhase() {
    if (state.graduated || state.failed) return "decided";
    if (state.totalSold >= TOTAL) return "soldout";
    if (nowS() < CFG.SALE_OPEN_TS) return "before";
    return "open";
  }

  function renderSale() {
    const widget = $("saleWidget");
    const note = $("slStateNote");
    if (!widget || !note) return;
    if (state.loadError && !state.loaded) {
      widget.hidden = true;
      note.textContent = T("sl_load_error");
      return;
    }
    if (!state.loaded) return; // first read still in flight — page stays as published
    const phase = salePhase();
    if (phase === "open") {
      const lt = tierOfPosition(state.totalSold + 1);
      const lEnd = lt === 1 ? T1_END : lt === 2 ? T2_END : TOTAL;
      setStatus("slLiveLine", T("sale_live", {
        sold: fmtInt(state.totalSold), tier: lt,
        price: fmtWei(priceWeiOfTier(lt)),
        left: fmtInt(lEnd - state.totalSold),
      }));
    } else {
      setStatus("slLiveLine", "");
    }
    if (phase !== "open") {
      for (let n = 1; n <= 3; n++) { const st = $("tierStrip" + n); if (st) st.hidden = true; }
    }
    if (phase === "decided") {
      widget.hidden = true;
      note.textContent = T("sl_closed");
      return;
    }
    if (phase === "soldout") {
      widget.hidden = true;
      note.textContent = T("sl_sold_out");
      return;
    }
    if (phase === "before") {
      widget.hidden = true;
      note.textContent = T("sl_not_open");
      return;
    }
    // open
    note.textContent = state.openedAt === 0
      ? T("sl_first_note")
      : nowS() < state.openedAt + PRELUDE_WINDOW_S
        ? T("sl_prelude_only", { time: fmtTimeUtc(state.openedAt + PRELUDE_WINDOW_S) })
        : "";
    widget.hidden = false;
    const bar = $("slBar");
    if (bar) bar.style.width = ((state.totalSold / TOTAL) * 100).toFixed(1) + "%";
    setStatus("slProgress", T("sl_progress", { sold: fmtInt(state.totalSold), total: fmtInt(TOTAL) }));
    const tier = tierOfPosition(state.totalSold + 1);
    const tierEnd = tier === 1 ? T1_END : tier === 2 ? T2_END : TOTAL;
    setStatus("slTierLine", T("sl_tier_now", {
      tier,
      price: fmtWei(priceWeiOfTier(tier)),
      left: fmtInt(tierEnd - state.totalSold),
    }));
    // Per-tier sold strip under the tier card currently selling:
    // progress counts within the tier (1,500 / 3,000 / 500), while the
    // overall bar below the buy controls counts the whole 5,000.
    const tierStart = tier === 1 ? 0 : tier === 2 ? T1_END : T2_END;
    const tierSize = tierEnd - tierStart;
    const soldInTier = state.totalSold - tierStart;
    for (let n = 1; n <= 3; n++) {
      const strip = $("tierStrip" + n);
      if (!strip) continue;
      strip.hidden = n !== tier;
      if (n !== tier) continue;
      const line = $("tierStripLine" + n);
      if (line) line.textContent = T("sl_tier_progress", {
        tier, sold: fmtInt(soldInTier), total: fmtInt(tierSize),
      });
      const tbar = $("tierStripBar" + n);
      if (tbar) tbar.style.width = ((soldInTier / tierSize) * 100).toFixed(1) + "%";
      const sub = $("tierStripSub" + n);
      if (sub) sub.textContent = tier < 3
        ? T("sl_tier_left_next", {
            left: fmtInt(tierEnd - state.totalSold),
            next: tier + 1,
            price: fmtWei(priceWeiOfTier(tier + 1)),
          })
        : T("sl_tier_left_last", { left: fmtInt(tierEnd - state.totalSold) });
    }
    // quantity bounds: sale remainder, and the wallet cap when known
    const acct = pageAccount();
    let maxQty = Math.min(MAX_PER_WALLET, TOTAL - state.totalSold);
    if (acct) maxQty = Math.min(maxQty, MAX_PER_WALLET - state.bought);
    const qtyEl = $("slQty");
    if (qtyEl) {
      qtyEl.max = String(Math.max(0, maxQty));
      if (Number(qtyEl.value) > maxQty) qtyEl.value = String(Math.max(1, maxQty));
      if (Number(qtyEl.value) < 1) qtyEl.value = "1";
    }
    const buyBtn = $("slBuyBtn");
    if (buyBtn) buyBtn.disabled = maxQty <= 0;
    // referral note
    const refEl = $("slRefNote");
    if (refEl) {
      refEl.textContent = REF_PARAM && !(acct && REF_PARAM.toLowerCase() === acct.toLowerCase())
        ? T("sl_ref_note", { addr: shortAddr(REF_PARAM) })
        : "";
    }
    // my line
    const yoursEl = $("slYours");
    if (yoursEl) {
      yoursEl.textContent = !acct ? ""
        : state.bought >= MAX_PER_WALLET ? T("sl_cap")
        : T("sl_yours", { bought: state.bought, held: state.passHeld });
    }
    if (state.loadError) setStatus("slStatus", T("sl_load_error"));
    updateSaleTotal();
  }

  function saleQty() {
    const el = $("slQty");
    const n = el ? Math.floor(Number(el.value)) : 1;
    return Number.isFinite(n) && n > 0 ? n : 1;
  }

  function updateSaleTotal() {
    const el = $("slTotal");
    if (!el || !state.loaded || salePhase() !== "open") return;
    el.textContent = T("sl_total", { amt: fmtWei(costWei(state.totalSold, saleQty())) });
  }

  async function doBuySale() {
    const s = await signerOnBsc("slStatus");
    if (!s) return;
    const rpc = s.provider;
    const sale = new ethers.Contract(CFG.SALE_ADDRESS, SALE_ABI, rpc);
    const registry = new ethers.Contract(CFG.AGENT_ID_REGISTRY, REGISTRY_ABI, rpc);
    if ((await registry.balanceOf(s.account)) === 0n) {
      setStatus("slStatus", T("sl_need_agentid"));
      return;
    }
    // Fresh state — the price and every gate are read again now,
    // never trusted from the rendered page.
    const [sold, openedAt, bought] = await Promise.all([
      sale.totalSold(), sale.openedAt(), sale.primaryPurchases(s.account),
    ]);
    const soldN = Number(sold);
    if (soldN >= TOTAL) { setStatus("slStatus", T("sl_sold_out")); return; }
    const inWindow = Number(openedAt) === 0 || nowS() < Number(openedAt) + PRELUDE_WINDOW_S;
    if (inWindow && deployed(CFG.PRELUDE_ADDRESS)) {
      const prelude = new ethers.Contract(CFG.PRELUDE_ADDRESS, PRELUDE_ABI, rpc);
      if (!(await prelude.isRegistered(s.account))) {
        setStatus("slStatus", T("sl_prelude_you_no"));
        return;
      }
    }
    const room = Math.min(MAX_PER_WALLET - Number(bought), TOTAL - soldN);
    if (room <= 0) { setStatus("slStatus", T("sl_cap")); return; }
    const count = Math.min(saleQty(), room);
    const total = costWei(soldN, count);
    const usdt = new ethers.Contract(CFG.USDT_ADDRESS, USDT_ABI, s.signer);
    if ((await usdt.balanceOf(s.account)) < total) {
      setStatus("slStatus", T("sl_need_usdt"));
      return;
    }
    // Referrer: only a Pass holder can be credited (the contract
    // reverts otherwise). An ineligible or self referrer downgrades
    // to a plain purchase — it never blocks the buyer.
    let referrer = ZERO;
    if (REF_PARAM && REF_PARAM.toLowerCase() !== s.account.toLowerCase() && deployed(CFG.PASS_ADDRESS)) {
      const pass = new ethers.Contract(CFG.PASS_ADDRESS, PASS_ABI, rpc);
      if ((await pass.balanceOf(REF_PARAM)) >= 1n) referrer = REF_PARAM;
      else setStatus("slRefNote", T("sl_ref_ineligible"));
    }
    const allowance = await usdt.allowance(s.account, CFG.SALE_ADDRESS);
    if (allowance < total) {
      setStatus("slStatus", T("sl_approve"));
      const atx = await usdt.approve(CFG.SALE_ADDRESS, total);
      await atx.wait();
    }
    setStatus("slStatus", T("sl_buy_sent"));
    const saleW = new ethers.Contract(CFG.SALE_ADDRESS, SALE_ABI, s.signer);
    const tx = await saleW.buy(count, referrer);
    await tx.wait();
    setStatus("slStatus", T("sl_bought", {
      n: count,
      vers: fmtInt(Number(ethers.formatUnits(total * 10n, 18))),
    }));
    await refreshSale();
    await refreshPresale();
  }

  // ================= direct presale =================
  async function refreshPresale() {
    if (!deployed(CFG.PRESALE_ADDRESS) || typeof ethers === "undefined") return;
    const okRead = await window.SymphonyRead.attempt(async (rpc) => {
      const presale = new ethers.Contract(CFG.PRESALE_ADDRESS, PRESALE_ABI, rpc);
      state.psOpen = await presale.isOpen();
      if (!state.loaded && deployed(CFG.SALE_ADDRESS)) {
        const sale = new ethers.Contract(CFG.SALE_ADDRESS, SALE_ABI, rpc);
        state.totalSold = Number(await sale.totalSold());
      }
      const acct = pageAccount();
      if (acct) {
        try {
          state.psContributedWei = await presale.contributionOf(acct);
          state.psOwed = Number(ethers.formatUnits(await presale.opusOwedOf(acct), 18));
        } catch (e) { /* display only */ }
      }
      state.psLoaded = true;
    });
    state.psLoadError = !okRead;
    renderPresale();
  }

  function renderPresale() {
    const widget = $("presaleWidget");
    if (!widget) return;
    if (state.psLoadError && !state.psLoaded) {
      widget.hidden = false;
      setStatus("psState", T("ps_load_error"));
      const c = $("psControls"); if (c) c.hidden = true;
      return;
    }
    if (!state.psLoaded) return;
    widget.hidden = false;
    const controls = $("psControls");
    if (!state.psOpen) {
      if (controls) controls.hidden = true;
      setStatus("psState", state.totalSold >= T1_END
        ? T("ps_closed")
        : T("ps_progress", { sold: fmtInt(state.totalSold), total: fmtInt(T1_END) }));
      return;
    }
    if (controls) controls.hidden = false;
    setStatus("psState", T("ps_open"));
    const yoursEl = $("psYours");
    if (yoursEl) {
      yoursEl.textContent = state.psContributedWei > 0n
        ? T("ps_yours", { used: fmtWei(state.psContributedWei), owed: fmtInt(state.psOwed) })
        : "";
    }
    if (state.psLoadError) setStatus("psStatus", T("ps_load_error"));
    updatePresaleGet();
  }
  function presaleAmountWei() {
    const el = $("psAmount");
    if (!el) return 0n;
    try { return ethers.parseUnits(String(el.value || "0"), 18); } catch (e) { return 0n; }
  }

  function updatePresaleGet() {
    const el = $("psYouGet");
    if (!el || !state.psOpen) return;
    const wei = presaleAmountWei();
    const opus = Number(ethers.formatUnits(wei, 18)) * PRESALE_OPUS_PER_USDT;
    el.textContent = wei > 0n ? T("ps_you_get", { opus: fmtInt(opus) }) : "";
  }

  async function doBuyPresale() {
    const s = await signerOnBsc("psStatus");
    if (!s) return;
    const rpc = s.provider;
    const registry = new ethers.Contract(CFG.AGENT_ID_REGISTRY, REGISTRY_ABI, rpc);
    if ((await registry.balanceOf(s.account)) === 0n) {
      setStatus("psStatus", T("sl_need_agentid"));
      return;
    }
    const presale = new ethers.Contract(CFG.PRESALE_ADDRESS, PRESALE_ABI, rpc);
    if (!(await presale.isOpen())) { setStatus("psStatus", T("ps_closed")); return; }
    const amount = presaleAmountWei();
    if (amount <= 0n) return;
    const contributed = await presale.contributionOf(s.account);
    const capWei = BigInt(PRESALE_CAP_USDT) * 10n ** 18n;
    if (contributed + amount > capWei) {
      setStatus("psStatus", T("ps_cap", { used: fmtWei(contributed) }));
      return;
    }
    const usdt = new ethers.Contract(CFG.USDT_ADDRESS, USDT_ABI, s.signer);
    if ((await usdt.balanceOf(s.account)) < amount) {
      setStatus("psStatus", T("sl_need_usdt"));
      return;
    }
    const allowance = await usdt.allowance(s.account, CFG.PRESALE_ADDRESS);
    if (allowance < amount) {
      setStatus("psStatus", T("ps_approve"));
      const atx = await usdt.approve(CFG.PRESALE_ADDRESS, amount);
      await atx.wait();
    }
    setStatus("psStatus", T("ps_buy_sent"));
    const presaleW = new ethers.Contract(CFG.PRESALE_ADDRESS, PRESALE_ABI, s.signer);
    const tx = await presaleW.buy(amount);
    await tx.wait();
    setStatus("psStatus", T("ps_bought", {
      opus: fmtInt(Number(ethers.formatUnits(amount, 18)) * PRESALE_OPUS_PER_USDT),
    }));
    await refreshPresale();
  }

  // ================= buyer bounty panel =================
  // Date-gated only: the panel appears by itself when the public
  // phase opens (SALE_OPEN_TS + 24h = 13 Dec 2026, 12:00 UTC) and
  // closes at sell-out or at the verdict (SALE_END_TS). It needs
  // no contract to appear; once the sale state is loaded it also
  // reports the live sold count and the Tier 1 note. The entry
  // form itself is a Google Form (BOUNTY_FORM_URL in config.js —
  // see ../BOUNTY-FORM-SPEC.md); while the URL is empty the panel
  // shows its pending line instead of the button.
  function renderBounty() {
    const panel = $("bountyPanel");
    if (!panel) return;
    const openTs = (CFG.SALE_OPEN_TS || 0) + PRELUDE_WINDOW_S;
    const now = nowS();
    if (!openTs || now < openTs) { panel.hidden = true; return; }
    const closed = now >= (CFG.SALE_END_TS || Infinity)
      || state.graduated || state.failed
      || (state.loaded && state.totalSold >= TOTAL);
    panel.hidden = false;
    setStatus("bountyNote", closed ? ""
      : state.loaded && state.totalSold >= T1_END ? T("bounty_note_t1")
      : T("bounty_note_open"));
    setStatus("bountyStatus", closed ? T("bounty_closed")
      : state.loaded ? T("bounty_status", { sold: fmtInt(state.totalSold), total: fmtInt(TOTAL) })
      : "");
    const btnWrap = $("bountyBtnWrap");
    const pending = $("bountyPending");
    const url = typeof CFG.BOUNTY_FORM_URL === "string" ? CFG.BOUNTY_FORM_URL.trim() : "";
    if (closed) {
      if (btnWrap) btnWrap.hidden = true;
      if (pending) pending.hidden = true;
    } else if (url) {
      const btn = $("bountyBtn");
      if (btn) btn.href = url;
      if (btnWrap) btnWrap.hidden = false;
      if (pending) pending.hidden = true;
    } else {
      if (btnWrap) btnWrap.hidden = true;
      if (pending) pending.hidden = false;
    }
  }

  // ================= wiring =================
  function wireClick(id, fn, statusId) {
    const el = $(id);
    if (el) el.addEventListener("click", () => fn().catch((e) => setStatus(statusId, errText(e))));
  }
  wireClick("slBuyBtn", doBuySale, "slStatus");
  wireClick("psBuyBtn", doBuyPresale, "psStatus");
  const qtyEl = $("slQty");
  if (qtyEl) qtyEl.addEventListener("input", updateSaleTotal);
  const amtEl = $("psAmount");
  if (amtEl) amtEl.addEventListener("input", updatePresaleGet);

  if (deployed(CFG.SALE_ADDRESS) || deployed(CFG.PRESALE_ADDRESS)) {
    const boot = () => { refreshSale(); refreshPresale(); };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
    else boot();
    setInterval(boot, 60000);
  }
  // The bounty panel is date-gated and renders even before the
  // phase-2 addresses exist.
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", renderBounty);
  else renderBounty();
  setInterval(renderBounty, 60000);
})();
