// verify.js — "Verify it yourself" page.
//
// Two exhibits, both read-only:
//  1. Address check — enter any BNB Chain address and read its
//     Agent ID name (SPACE ID registry handleOf), Prelude
//     registration + Pass number, Soundcheck streak and total
//     check-ins, and its melody, all live from the contracts.
//     The melody is recomputed in the browser from the address
//     bytes by the public recipe — the same derivation the
//     Songbook uses — so nothing here has to be taken on trust.
//  2. The contract directory — every SYMPHONY contract from
//     config.js with BscScan and Sourcify links. Phase-2 rows
//     show their deploy date until the addresses land (6 Dec
//     2026); the directory is config-driven, so deploy day only
//     fills config.js and this page completes itself.
//
// Read failures render a visible error — never a silent blank.
(function () {
  const CFG = window.SYMPHONY_CONFIG || {};
  const ABI = window.SYMPHONY_ABI || {};
  const T = (key, vars) => (window.t ? window.t(key, vars) : key);
  const $ = (id) => document.getElementById(id);
  let currentAddr = null;
  let playPoll = null;

  // ---- staff rendering (same geometry as the Songbook) ----
  const PC_STEP = { 0: 0, 2: 1, 4: 2, 5: 3, 7: 4, 9: 5, 11: 6 };
  function stepOf(midi) {
    const pc = ((midi % 12) + 12) % 12;
    const oct = Math.floor(midi / 12) - 1;
    return (oct - 4) * 7 + PC_STEP[pc];
  }
  const Y = (step) => 58 - step * 4.5;
  function staffSvg(notes) {
    const W = 720, H = 72;
    let out = `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-hidden="true" preserveAspectRatio="none">`;
    for (const s of [2, 4, 6, 8, 10]) {
      out += `<line x1="4" y1="${Y(s)}" x2="${W - 4}" y2="${Y(s)}" stroke="#3d4f8a" stroke-width="1"/>`;
    }
    out += `<line x1="${W - 12}" y1="${Y(10)}" x2="${W - 12}" y2="${Y(2)}" stroke="#e8e6df" stroke-width="1.2"/>`;
    out += `<rect x="${W - 8}" y="${Y(10)}" width="3.4" height="${Y(2) - Y(10)}" fill="#e8e6df"/>`;
    notes.forEach((n, i) => {
      const step = stepOf(n.midi);
      const x = 34 + i * 92;
      const y = Y(step);
      if (step <= 0) out += `<line x1="${x - 11}" y1="${Y(0)}" x2="${x + 11}" y2="${Y(0)}" stroke="#3d4f8a" stroke-width="1"/>`;
      if (step >= 12) out += `<line x1="${x - 11}" y1="${Y(12)}" x2="${x + 11}" y2="${Y(12)}" stroke="#3d4f8a" stroke-width="1"/>`;
      const up = step <= 5;
      const sx = up ? x + 5 : x - 5;
      const sy = up ? y - 26 : y + 26;
      out += `<line x1="${sx}" y1="${y}" x2="${sx}" y2="${sy}" stroke="#e8e6df" stroke-width="1.4"/>`;
      if (n.beats === 0.5) {
        const dir = up ? 1 : -1;
        out += `<path d="M ${sx} ${sy} q 10 ${4 * dir} 8 ${14 * dir} q -1 -8 -8 -10 Z" fill="#e8e6df"/>`;
      }
      out += `<ellipse cx="${x}" cy="${y}" rx="5.6" ry="4" fill="#f0d47a" transform="rotate(-18 ${x} ${y})"/>`;
    });
    out += "</svg>";
    return out;
  }

  // ---- address check ----
  function setStatus(txt) {
    const el = $("vfStatus");
    if (el) el.textContent = txt || "";
  }

  async function check() {
    const raw = ($("vfAddr").value || "").trim();
    if (!window.ethers || !ethers.isAddress(raw)) {
      $("vfResult").hidden = true;
      setStatus(T("vf_invalid"));
      return;
    }
    const addr = ethers.getAddress(raw);
    setStatus(T("vf_checking"));
    // Failover across the read pool (window.SymphonyRead); the
    // visible error below now appears only when every endpoint
    // failed, never because the first one hiccuped.
    const okRead = await window.SymphonyRead.attempt(async (p) => {
      const registry = new ethers.Contract(CFG.AGENT_ID_REGISTRY,
        ["function handleOf(address) view returns (string)"], p);
      const prelude = new ethers.Contract(CFG.PRELUDE_ADDRESS, ABI.PreludeRegistry, p);
      const sc = new ethers.Contract(CFG.SOUNDCHECK_ADDRESS, ABI.Soundcheck, p);
      const [name, registered, passId, streak, total] = await Promise.all([
        registry.handleOf(addr).catch(() => ""),
        prelude.isRegistered(addr),
        prelude.passOf(addr),
        sc.streakOf(addr),
        sc.totalCheckInsOf(addr),
      ]);
      $("vfName").textContent = name
        ? (name.includes(".") ? name : name + ".ai")
        : T("vf_no_agentid");
      $("vfPrelude").textContent = registered
        ? T("vf_pass_yes", { n: passId.toString() })
        : T("vf_pass_no");
      $("vfStreak").textContent = streak.toString();
      $("vfTotal").textContent = total.toString();
      const notes = window.SymphonyMelody ? window.SymphonyMelody.deriveMelody(addr) : null;
      $("vfStaff").innerHTML = notes ? staffSvg(notes) : "";
      $("vfNotes").textContent = notes ? notes.map((n) => n.name).join(" · ") : "";
      currentAddr = addr;
      $("vfResult").hidden = false;
      setStatus("");
    });
    if (!okRead) {
      $("vfResult").hidden = true;
      setStatus(T("vf_error"));
    }
  }

  function refreshPlayLabel() {
    const b = $("vfPlay");
    if (!b) return;
    const playing = currentAddr && window.SymphonyMelody && window.SymphonyMelody.isPlaying();
    b.textContent = playing ? T("sb_stop") : T("sb_play");
  }
  function watchPlay() {
    if (playPoll) clearInterval(playPoll);
    playPoll = setInterval(() => {
      if (!window.SymphonyMelody || !window.SymphonyMelody.isPlaying()) {
        clearInterval(playPoll);
        playPoll = null;
      }
      refreshPlayLabel();
    }, 400);
  }

  $("vfBtn").addEventListener("click", check);
  $("vfAddr").addEventListener("keydown", (e) => { if (e.key === "Enter") check(); });
  $("vfPlay").addEventListener("click", () => {
    if (!currentAddr || !window.SymphonyMelody) return;
    if (window.SymphonyMelody.isPlaying()) {
      window.SymphonyMelody.stop();
      refreshPlayLabel();
      return;
    }
    window.SymphonyMelody.playAddress(currentAddr);
    refreshPlayLabel();
    watchPlay();
  });

  // ---- contract directory ----
  const PHASE1 = [
    ["PreludeRegistry", CFG.PRELUDE_ADDRESS],
    ["Soundcheck", CFG.SOUNDCHECK_ADDRESS],
    ["TreasuryVault", CFG.VAULT_ADDRESS],
    ["Agent ID registry (SPACE ID)", CFG.AGENT_ID_REGISTRY],
    ["USDT (BSC)", CFG.USDT_ADDRESS],
  ];
  const PHASE2 = [
    ["SymphonySale", CFG.SALE_ADDRESS],
    ["SymphonyPass", CFG.PASS_ADDRESS],
    ["VersToken (VERS)", CFG.VERS_ADDRESS],
    ["RestToken (REST)", CFG.REST_ADDRESS],
    ["OpusPresale", CFG.PRESALE_ADDRESS],
    ["SymphonyMarket", CFG.MARKET_ADDRESS],
    ["TreasuryVault", CFG.VAULT2_ADDRESS],
    ["OpusToken (OPUS)", CFG.OPUS_ADDRESS],
    ["ScherzoKey", CFG.KEY_ADDRESS],
    ["OpusDistributor", CFG.DISTRIBUTOR_ADDRESS],
    ["TeamVesting", CFG.VESTING_ADDRESS],
  ];
  function contractRow(name, addr) {
    if (!addr) {
      return `<div class="vf-contract"><span class="vf-cname">${name}</span><span class="muted">${T("vf_deploying")}</span></div>`;
    }
    return `<div class="vf-contract"><span class="vf-cname">${name}</span><code>${addr}</code>` +
      `<span class="vf-links"><a href="https://bscscan.com/address/${addr}" target="_blank" rel="noopener">BscScan</a> · ` +
      `<a href="https://sourcify.dev/#/lookup/${addr}" target="_blank" rel="noopener">Sourcify</a></span></div>`;
  }
  function renderContracts() {
    $("vfContracts1").innerHTML = PHASE1.map(([n, a]) => contractRow(n, a)).join("");
    $("vfContracts2").innerHTML = PHASE2.map(([n, a]) => contractRow(n, a)).join("");
  }
  function applyPh() {
    const inp = $("vfAddr");
    if (inp) inp.placeholder = T("vf_addr_ph");
  }
  document.addEventListener("symphony-lang-changed", () => {
    renderContracts();
    applyPh();
    refreshPlayLabel();
  });
  renderContracts();
  applyPh();
  refreshPlayLabel();
})();
