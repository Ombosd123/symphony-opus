// seat.js — PublicSeat free mint page (deploy 15 Dec 2026).
// Free, soulbound, Agent-ID-gated ERC-721; presence only, no OPUS claim.
(function () {
  const CFG = window.SYMPHONY_CONFIG;
  const T = (key, vars) => (window.t ? window.t(key, vars) : key);
  const $ = (id) => document.getElementById(id);
  const SEAT_ABI = [
    "function mint()",
    "function totalMinted() view returns (uint256)",
    "function seatsLeft() view returns (uint256)",
    "function seatOf(address) view returns (uint256)",
    "function mintEnd() view returns (uint256)",
  ];
  const REG_ABI = ["function balanceOf(address) view returns (uint256)"];
  let account = null;

  async function refreshCount() {
    let done = false;
    await window.SymphonyRead.attempt(async (provider) => {
      const seat = new ethers.Contract(CFG.SEAT_ADDRESS, SEAT_ABI, provider);
      const sale = new ethers.Contract(CFG.SALE_ADDRESS, ["function totalSold() view returns (uint256)"], provider);
      const [minted, left, sold] = await Promise.all([seat.totalMinted(), seat.seatsLeft(), sale.totalSold()]);
      document.getElementById("passCount").textContent = `Passes sold: ${sold} / 5,000 — verdict 30 Dec 2026: Failed. Seat minting is closed; Pass holders claim 100% USDT refunds in the Verdict Room until 13 Jan 2027, 12:00 UTC.`;
      $("seatCount").textContent = T("seat_count", { n: minted.toString(), left: left.toString() });
      if (Math.floor(Date.now() / 1000) >= (CFG.SALE_END_TS || Infinity)) { const b = $("mintSeatBtn"); if (b) b.disabled = true; }
      done = true;
    });
    if (!done) $("seatCount").textContent = "—";
  }

  async function refreshMine(provider) {
    const seat = new ethers.Contract(CFG.SEAT_ADDRESS, SEAT_ABI, provider);
    const reg = new ethers.Contract(CFG.AGENT_ID_REGISTRY, REG_ABI, provider);
    const [mine, agentBal, end] = await Promise.all([
      seat.seatOf(account), reg.balanceOf(account), seat.mintEnd(),
    ]);
    const btn = $("mintSeatBtn");
    if (mine > 0n) {
      $("seatStatus").textContent = T("seat_mine", { n: mine.toString() });
      btn.disabled = true;
    } else if (Math.floor(Date.now() / 1000) >= Number(end)) {
      $("seatStatus").textContent = T("seat_closed");
      btn.disabled = true;
    } else if (agentBal === 0n) {
      $("seatStatus").textContent = T("seat_none_agent");
      btn.disabled = true;
    } else {
      $("seatStatus").textContent = "";
      btn.disabled = false;
    }
  }

  async function connect() {
    const { provider, error } = await window.SymphonyWallet.provider();
    if (error) {
      $("seatStatus").textContent = T(error === "switch" ? "w_switch_chain" : "w_no_wallet");
      return null;
    }
    const signer = await provider.getSigner();
    account = await signer.getAddress();
    $("walletStatus").textContent = T("w_connected", { addr: account });
    await refreshMine(provider);
    return { provider, signer };
  }

  async function mint() {
    const btn = $("mintSeatBtn");
    btn.disabled = true;
    try {
      let signer;
      if (account) {
        const { provider, error } = await window.SymphonyWallet.provider();
        if (error) throw new Error(error);
        signer = await provider.getSigner();
      } else {
        const c = await connect();
        if (!c) { btn.disabled = false; return; }
        signer = c.signer;
        if (btn.disabled) return; // already seated / no Agent ID / closed
      }
      const seat = new ethers.Contract(CFG.SEAT_ADDRESS, SEAT_ABI, signer);
      const tx = await seat.mint({ value: 0 });
      $("seatStatus").textContent = "…";
      await tx.wait();
      $("seatStatus").textContent = T("seat_done");
      await refreshCount();
      const { provider } = await window.SymphonyWallet.provider();
      if (provider) await refreshMine(provider);
    } catch (e) {
      $("seatStatus").textContent = String((e && e.shortMessage) || (e && e.message) || e).slice(0, 220);
      btn.disabled = false;
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    refreshCount();
    const cb = $("connectBtn");
    if (cb) cb.addEventListener("click", connect);
    $("mintSeatBtn").addEventListener("click", mint);
    if (!account) $("seatStatus").textContent = T("seat_connect_first");
  });
  document.addEventListener("symphony-lang-changed", () => {
    refreshCount();
    if (!account) $("seatStatus").textContent = T("seat_connect_first");
  });
})();
