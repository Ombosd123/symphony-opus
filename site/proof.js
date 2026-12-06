// proof.js — the Proof Wall page.
//
// The refund promise, rendered as live checkable numbers instead
// of a claim: three escrows, every figure read from the contracts
// by the visitor's own browser as the page loads, through the
// shared read pool (window.SymphonyRead) — the same failover the
// rest of the site uses.
//
//  1. TreasuryVault (live since phase 1): its USDT balance and its
//     claimer() — the only wallet that can ever withdraw from it,
//     read from the contract rather than from this site's config.
//  2. Sale escrow: the sale contract's USDT balance against the
//     exact refund obligation implied by totalSold under the tier
//     ladder (positions 1–1,500 × 1 USDT, 1,501–4,500 × 1.5,
//     4,501–5,000 × 2 — the same per-position math the contract's
//     own buy loop charges, straddles included), as a coverage
//     ratio. Dormant until config.js carries the sale address
//     (deploy day, 6 Dec 2026): until then the panel shows the
//     deploy date, exactly like the Verify page's phase-2 rows.
//  3. Presale escrow: USDT held, USDT contributed in total, and
//     OPUS sold against the 5,000,000 presale cap (opusSold() /
//     totalRaised() are public views on OpusPresale). Same dormant
//     treatment until its address lands.
//
// A failed read renders a visible error — never a silent blank.
(function () {
  const CFG = window.SYMPHONY_CONFIG || {};
  const T = (key, vars) => (window.t ? window.t(key, vars) : key);
  const $ = (id) => document.getElementById(id);
  const ZERO = "0x0000000000000000000000000000000000000000";
  const deployed = (a) => typeof a === "string" && /^0x[0-9a-fA-F]{40}$/.test(a) && a !== ZERO;

  const USDT_ABI = ["function balanceOf(address) view returns (uint256)"];
  const VAULT_ABI = ["function claimer() view returns (address)"];
  const SALE_ABI = ["function totalSold() view returns (uint256)"];
  const PRESALE_ABI = [
    "function opusSold() view returns (uint256)",
    "function totalRaised() view returns (uint256)",
  ];
  const PRESALE_OPUS_CAP = 5000000n;

  function groupInt(s) {
    return s.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }
  // wei (18dp) -> "1,234.56" — at most 2 decimals, trailing zeros cut
  function fmtUsdt(wei) {
    const s = ethers.formatUnits(wei, 18);
    const [i, f = ""] = s.split(".");
    const frac = (f + "00").slice(0, 2).replace(/0+$/, "");
    return groupInt(i) + (frac ? "." + frac : "");
  }
  function fmtInt(n) {
    return groupInt(n.toString());
  }
  // Exact refund obligation (USDT wei) for `sold` Passes under the
  // tier ladder — per-position pricing, identical to the contract.
  function obligationWei(sold) {
    const t1 = sold < 1500n ? sold : 1500n;
    const t2 = sold <= 1500n ? 0n : (sold < 4500n ? sold - 1500n : 3000n);
    const t3 = sold <= 4500n ? 0n : sold - 4500n;
    return t1 * (10n ** 18n) + t2 * 15n * (10n ** 17n) + t3 * 2n * (10n ** 18n);
  }
  function setStatus(id, txt) {
    const el = $(id);
    if (el) el.textContent = txt || "";
  }

  // ---- 1. TreasuryVault (live now) ----
  async function loadVault() {
    setStatus("pfVaultStatus", T("pf_loading"));
    const ok = await window.SymphonyRead.attempt(async (p) => {
      const usdt = new ethers.Contract(CFG.USDT_ADDRESS, USDT_ABI, p);
      const vault = new ethers.Contract(CFG.VAULT_ADDRESS, VAULT_ABI, p);
      const [bal, claimer] = await Promise.all([
        usdt.balanceOf(CFG.VAULT_ADDRESS),
        vault.claimer(),
      ]);
      $("pfVaultBal").textContent = fmtUsdt(bal) + " USDT";
      $("pfVaultClaimer").textContent = claimer;
    });
    setStatus("pfVaultStatus", ok ? "" : T("pf_error"));
  }

  // ---- 2. Sale escrow ----
  async function loadSale() {
    if (!deployed(CFG.SALE_ADDRESS)) {
      $("pfSaleDormant").hidden = false;
      $("pfSaleRows").hidden = true;
      return;
    }
    $("pfSaleDormant").hidden = true;
    $("pfSaleRows").hidden = false;
    setStatus("pfSaleStatus", T("pf_loading"));
    const ok = await window.SymphonyRead.attempt(async (p) => {
      const usdt = new ethers.Contract(CFG.USDT_ADDRESS, USDT_ABI, p);
      const sale = new ethers.Contract(CFG.SALE_ADDRESS, SALE_ABI, p);
      const [sold, bal] = await Promise.all([
        sale.totalSold(),
        usdt.balanceOf(CFG.SALE_ADDRESS),
      ]);
      const owed = obligationWei(sold);
      $("pfSaleSold").textContent = fmtInt(sold);
      $("pfSaleBal").textContent = fmtUsdt(bal) + " USDT";
      $("pfSaleOwed").textContent = fmtUsdt(owed) + " USDT";
      if (owed === 0n) {
        $("pfSaleCover").textContent = T("pf_no_sales");
      } else {
        // hundredths of a percent, in BigInt — no float drift
        const pct100 = (bal * 10000n) / owed;
        $("pfSaleCover").textContent =
          groupInt((pct100 / 100n).toString()) + "." +
          (pct100 % 100n).toString().padStart(2, "0") + "%";
      }
    });
    setStatus("pfSaleStatus", ok ? "" : T("pf_error"));
  }

  // ---- 3. Presale escrow ----
  async function loadPresale() {
    if (!deployed(CFG.PRESALE_ADDRESS)) {
      $("pfPreDormant").hidden = false;
      $("pfPreRows").hidden = true;
      return;
    }
    $("pfPreDormant").hidden = true;
    $("pfPreRows").hidden = false;
    setStatus("pfPreStatus", T("pf_loading"));
    const ok = await window.SymphonyRead.attempt(async (p) => {
      const usdt = new ethers.Contract(CFG.USDT_ADDRESS, USDT_ABI, p);
      const pre = new ethers.Contract(CFG.PRESALE_ADDRESS, PRESALE_ABI, p);
      const [bal, raised, opusSold] = await Promise.all([
        usdt.balanceOf(CFG.PRESALE_ADDRESS),
        pre.totalRaised(),
        pre.opusSold(),
      ]);
      $("pfPreBal").textContent = fmtUsdt(bal) + " USDT";
      $("pfPreRaised").textContent = fmtUsdt(raised) + " USDT";
      $("pfPreSold").textContent =
        fmtInt(BigInt(ethers.formatUnits(opusSold, 18).split(".")[0])) +
        " / " + fmtInt(PRESALE_OPUS_CAP);
    });
    setStatus("pfPreStatus", ok ? "" : T("pf_error"));
  }

  function loadAll() {
    loadVault();
    loadSale();
    loadPresale();
  }
  document.addEventListener("symphony-lang-changed", loadAll);
  loadAll();
})();
