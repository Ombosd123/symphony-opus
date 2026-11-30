// profile.js — SYMPHONY Identity: the Music Passport page.
// Page order (locked design): (1) My Passport — the downloadable
// ivory card, (2) Detail Passport — the full navy document below.
// The document is NEVER stamped; the red MAESTRO stamp lives only
// on the card, and only for Opus Magnum holders, carrying a
// fragment of the holder's own Magnum mint transaction.
// Read-only: every value comes from public contract views and
// event logs over the read/log RPC pools. The visitor's wallet is
// used only to learn its address — this page never asks for a
// signature or a transaction.
(function () {
  const CFG = window.SYMPHONY_CONFIG || {};
  const ABI = window.SYMPHONY_ABI || {};
  const T = (key, vars) => (window.t ? window.t(key, vars) : key);
  const $ = (id) => document.getElementById(id);
  const BADGE_NAMES = ["—", "FIRST NOTE", "TUNING", "REHEARSAL", "FULL SCORE"];
  const BADGE_DAYS = [0, 1, 3, 7, 14];
  const STAMP_ROTS = [-7, 4, -3, 5, -5];
  const ERC20_BAL = ["function balanceOf(address) view returns (uint256)"];
  const HANDLE_OF = ["function handleOf(address) view returns (string)"];
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const PRELUDE_DEPLOY = Number(CFG.PRELUDE_DEPLOY_BLOCK) || 135078488;
  const SOUNDCHECK_DEPLOY = Number(CFG.SOUNDCHECK_DEPLOY_BLOCK) || 135078923;

  let account = null;
  let lastData = null; // cached reads, re-rendered on language change
  let loadFailed = false;
  let playPoll = null;

  function fmt18(v) {
    const s = ethers.formatUnits(v, 18);
    return s.includes(".") ? s.replace(/\.?0+$/, "") || "0" : s;
  }
  function setText(id, txt) { const el = $(id); if (el) el.textContent = txt; }
  function show(id, on) { const el = $(id); if (el) el.hidden = !on; }
  function displayName(d) {
    return d.agentName
      ? (d.agentName.includes(".") ? d.agentName : d.agentName + ".ai")
      : T("vf_no_agentid");
  }
  function fmtDate(ts) {
    const dt = new Date(ts * 1000);
    return dt.getUTCDate() + " " + MONTHS[dt.getUTCMonth()] + " " + dt.getUTCFullYear();
  }
  // "0x8f3ac2…9e21b7" — first 6 + last 4 hex digits after the 0x.
  function txFragment(hash) {
    if (!hash || hash.length < 12) return "";
    return "0x" + hash.slice(2, 8) + "…" + hash.slice(-4);
  }

  // ---- staff geometry (shared by both staffs) ----
  const PC_STEP = { 0: 0, 2: 1, 4: 2, 5: 3, 7: 4, 9: 5, 11: 6 };
  function stepOf(midi) {
    const pc = ((midi % 12) + 12) % 12;
    const oct = Math.floor(midi / 12) - 1;
    return (oct - 4) * 7 + PC_STEP[pc];
  }

  // ---- Detail-document staff (navy; same geometry as Verify) ----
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

  // ---- Card staff (ivory; the locked Ivory Score geometry) ----
  const CY = (step) => 109 - step * 8.5;
  function cardStaffSvg(notes) {
    const W = 1040, H = 130;
    const total = notes.reduce((a, n) => a + n.beats, 0) || 8;
    const unit = (W - 130) / total;
    let out = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-hidden="true">`;
    for (const s of [2, 4, 6, 8, 10]) {
      out += `<line x1="8" y1="${CY(s)}" x2="${W - 8}" y2="${CY(s)}" stroke="#3a3644" stroke-width="1"/>`;
    }
    out += `<line x1="${W - 20}" y1="${CY(10)}" x2="${W - 20}" y2="${CY(2)}" stroke="#3a3644" stroke-width="1.2"/>`;
    out += `<rect x="${W - 15}" y="${CY(10)}" width="3.4" height="${CY(2) - CY(10)}" fill="#3a3644"/>`;
    let cum = 0;
    notes.forEach((n) => {
      const step = stepOf(n.midi);
      const x = 70 + cum * unit + (unit * n.beats) / 2;
      cum += n.beats;
      const y = CY(step);
      if (step <= 0) out += `<line x1="${x - 13}" y1="${CY(0)}" x2="${x + 13}" y2="${CY(0)}" stroke="#3a3644" stroke-width="1"/>`;
      if (step >= 12) out += `<line x1="${x - 13}" y1="${CY(12)}" x2="${x + 13}" y2="${CY(12)}" stroke="#3a3644" stroke-width="1"/>`;
      const up = step <= 5;
      const sx = up ? x + 7 : x - 7;
      const sy = up ? y - 38 : y + 38;
      out += `<line x1="${sx}" y1="${y}" x2="${sx}" y2="${sy}" stroke="#2e2a22" stroke-width="1.8"/>`;
      if (n.beats === 0.5) {
        const dir = up ? 1 : -1;
        out += `<path d="M ${sx} ${sy} q 14 ${5 * dir} 11 ${20 * dir} q -2 -11 -11 -14 Z" fill="#2e2a22"/>`;
      }
      out += `<ellipse cx="${x}" cy="${y}" rx="8" ry="5.6" fill="#a87f1f" transform="rotate(-18 ${x} ${y})"/>`;
      out += `<text x="${x}" y="122" text-anchor="middle" font-size="13" fill="#8b7a4e">${n.name}</text>`;
    });
    out += "</svg>";
    return out;
  }

  // ---- log scans (LOG_RPCS pattern, as in market.js) ----
  // Registered and BadgeMinted are unique per user, so the scan
  // walks BACKWARD from the chain head and stops at the first hit.
  // The queries are filtered by the indexed user topic, which lets
  // endpoints serve far wider spans than the market's unfiltered
  // scan: the span starts wide and halves on refusal before the
  // next endpoint takes over. A null result means "not found or
  // unreadable" — callers degrade gracefully, never block the page.
  const logProviders = (Array.isArray(CFG.LOG_RPCS) ? CFG.LOG_RPCS : [])
    .filter((e) => e && typeof e.url === "string" && e.url.startsWith("https://"))
    .map((e) => ({ url: e.url, chunk: Math.max(500, Number(e.chunk) || 5000) }));
  if (!logProviders.length && typeof CFG.READ_RPC === "string") {
    logProviders.push({ url: CFG.READ_RPC, chunk: 5000 });
  }
  const logContracts = {};
  function logContract(address, abi, url) {
    const key = address.toLowerCase() + "|" + url;
    if (!logContracts[key]) {
      logContracts[key] = new ethers.Contract(address, abi, new ethers.JsonRpcProvider(url));
    }
    return logContracts[key];
  }
  const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));
  async function scanUserEvent(address, abi, makeFilter, fromBlock) {
    for (const ep of logProviders) {
      const contract = logContract(address, abi, ep.url);
      let head;
      try { head = await contract.runner.provider.getBlockNumber(); }
      catch (e) { continue; }
      if (head < fromBlock) return null;
      let chunk = 500000;
      let cursor = head;
      let failed = false;
      while (cursor >= fromBlock) {
        const start = Math.max(fromBlock, cursor - chunk + 1);
        let evs = null;
        for (let attempt = 0; attempt < 2 && evs === null; attempt++) {
          try { evs = await contract.queryFilter(makeFilter(contract), start, cursor); }
          catch (e) { if (attempt === 0) await sleepMs(500); }
        }
        if (evs === null) {
          if (chunk > 5000) { chunk = Math.max(5000, Math.floor(chunk / 5)); continue; }
          failed = true; break;
        }
        if (evs.length) {
          return { ev: evs[evs.length - 1], provider: contract.runner.provider };
        }
        cursor = start - 1;
      }
      if (!failed) return null; // the full range was served: truly absent
    }
    return null;
  }

  async function loadSongbook(passNo) {
    try {
      const res = await fetch("book-data.json", { cache: "no-store" });
      if (!res.ok) throw new Error("book unavailable");
      const book = await res.json();
      const sheets = Array.isArray(book.sheets) ? book.sheets : [];
      const idx = sheets.findIndex((s) => Number(s.id) === passNo);
      if (idx >= 0) return { page: Math.floor(idx / 12) + 1, sheet: passNo };
    } catch (e) { /* fall through to the order math */ }
    return { page: Math.ceil(passNo / 12), sheet: passNo };
  }

  async function connect() {
    if (!window.ethereum) { setText("profNote", T("prof_connect_note")); return; }
    try {
      const accs = await window.ethereum.request({ method: "eth_requestAccounts" });
      if (accs && accs.length) { account = accs[0]; await load(); }
    } catch (e) { /* user declined — the note stays */ }
  }

  async function load() {
    if (!account) {
      setText("profNote", T("prof_connect_note"));
      show("ppCardWrap", false);
      show("ppDetailH", false);
      show("ppDoc", false);
      return;
    }
    loadFailed = false;
    setText("profNote", T("prof_loading"));
    // Failover across the read pool (window.SymphonyRead). The
    // two phase-1 sections are the canary: their views answer for
    // every address, so if BOTH fail, the endpoint — not the
    // visitor — is at fault and the whole load retries against
    // the next endpoint. If every endpoint fails, the passport
    // renders a visible error — never silent defaults.
    let d = { badges: [false], magnum: false };
    const okRead = await window.SymphonyRead.attempt(async (p) => {
      d = { badges: [false], magnum: false };
      let preludeOk = false, scOk = false;
      try {
        const prelude = new ethers.Contract(CFG.PRELUDE_ADDRESS, ABI.PreludeRegistry, p);
        d.registered = await prelude.isRegistered(account);
        d.hasPass = await prelude.hasPass(account);
        if (d.registered) {
          try { d.passNo = Number(await prelude.passOf(account)); } catch (e) { d.passNo = 0; }
          try { d.refs = Number(await prelude.referralCount(account)); } catch (e) { d.refs = null; }
        }
        preludeOk = true;
      } catch (e) { d.registered = false; d.hasPass = false; }
      try {
        const registry = new ethers.Contract(CFG.AGENT_ID_REGISTRY, HANDLE_OF, p);
        d.agentName = await registry.handleOf(account);
      } catch (e) { d.agentName = ""; }
      try {
        const sc = new ethers.Contract(CFG.SOUNDCHECK_ADDRESS, ABI.Soundcheck, p);
        d.total = Number(await sc.totalCheckInsOf(account));
        d.streak = Number(await sc.streakOf(account));
        const lastDay = Number(await sc.lastCheckInDayOf(account));
        const today = Math.floor(Date.now() / 1000 / 86400);
        d.checkedToday = lastDay === today && d.total > 0;
        for (let t = 1; t <= 4; t++) d.badges.push((await sc.badgeOf(account, t)) !== 0n);
        d.magnum = await sc.hasMagnum(account);
        scOk = true;
      } catch (e) { d.total = 0; d.streak = 0; d.checkedToday = false; }
      // Phase-2 values the passport shows: Symphony Passes held
      // (the record's sale line) and the VERS ribbon balance. Each
      // appears only when its contract address is configured.
      d.sale = {};
      try {
        if (CFG.PASS_ADDRESS) {
          const pass = new ethers.Contract(CFG.PASS_ADDRESS, ERC20_BAL, p);
          d.sale.passHeld = Number(await pass.balanceOf(account));
        }
        if (CFG.VERS_ADDRESS) {
          const vers = new ethers.Contract(CFG.VERS_ADDRESS, ERC20_BAL, p);
          d.sale.vers = fmt18(await vers.balanceOf(account));
        }
      } catch (e) { /* a failing phase-2 read hides its value, never the page */ }
      if (!preludeOk && !scOk) throw new Error("read rpc unavailable");
    });
    if (!okRead) {
      // Every endpoint in the pool failed: say so, show nothing else.
      loadFailed = true;
      lastData = null;
      show("ppCardWrap", false);
      show("ppDetailH", false);
      show("ppDoc", false);
      setText("profNote", T("pp_error"));
      return;
    }
    // Enrichment reads — each degrades on its own, never the page:
    // the Songbook line (book-data.json, by Sheet number), the
    // joined date (the holder's Registered event), and — only for
    // Magnum holders — the Magnum mint transaction for the stamp.
    if (d.registered && d.passNo) {
      d.songbook = await loadSongbook(d.passNo);
      try {
        const reg = await scanUserEvent(
          CFG.PRELUDE_ADDRESS, ABI.PreludeRegistry,
          (c) => c.filters.Registered(account), PRELUDE_DEPLOY);
        if (reg) {
          const blk = await reg.provider.getBlock(reg.ev.blockNumber);
          if (blk) d.joinedTs = Number(blk.timestamp);
        }
      } catch (e) { /* joined date stays "—" */ }
      if (d.magnum) {
        try {
          const mint = await scanUserEvent(
            CFG.SOUNDCHECK_ADDRESS, ABI.Soundcheck,
            (c) => c.filters.BadgeMinted(account, 5), SOUNDCHECK_DEPLOY);
          if (mint) d.magnumTx = mint.ev.transactionHash;
        } catch (e) { /* the stamp still lands, without its TX line */ }
      }
    }
    lastData = d;
    setText("profNote", "");
    render();
  }

  function stampEl(name, day, earned, rot) {
    const div = document.createElement("div");
    div.className = earned ? "pp-stamp" : "pp-stamp locked";
    div.style.setProperty("--rot", rot + "deg");
    const star = document.createElement("span");
    star.className = "s-star"; star.textContent = "★";
    const nm = document.createElement("span");
    nm.className = "s-name"; nm.textContent = name;
    const dy = document.createElement("span");
    dy.className = "s-day";
    dy.textContent = T("pp_stamp_day", { d: day }) + " · " + (earned ? T("prof_earned") : T("pp_notyet"));
    div.appendChild(star); div.appendChild(nm); div.appendChild(dy);
    return div;
  }

  function renderCard(d, notes) {
    const on = !!d.registered;
    show("ppCardWrap", on);
    if (!on) return;
    setText("ppCardName", displayName(d));
    setText("ppCardSheet", d.passNo ? T("pp_card_no", { n: d.passNo }) : "—");
    setText("ppCardJoined", d.joinedTs ? fmtDate(d.joinedTs) : "—");
    const staff = $("ppCardStaff");
    if (staff) staff.innerHTML = notes ? cardStaffSvg(notes) : "";
    const stamp = $("ppCardStamp");
    if (stamp) {
      stamp.hidden = !d.magnum;
      if (d.magnum) {
        const txEl = $("ppCardTx");
        const frag = txFragment(d.magnumTx);
        if (txEl) {
          txEl.textContent = frag ? "TX " + frag : "";
          txEl.style.display = frag ? "" : "none";
        }
      }
    }
    setText("ppCardStampNote", d.magnum ? T("pp_card_stamp") : T("pp_card_nostamp"));
  }

  function render() {
    const d = lastData;
    if (!d || !account) return;
    const notes = window.SymphonyMelody ? window.SymphonyMelody.deriveMelody(account) : null;
    renderCard(d, notes);
    show("ppDetailH", true);
    show("ppDoc", true);
    const issued = !!d.registered;
    // Cover
    const chip = $("ppChip");
    if (chip) {
      chip.textContent = issued ? T("pp_chip_member") : T("pp_chip_pre");
      chip.className = issued ? "chip paid" : "chip verdict";
    }
    setText("ppCoverNo", issued && d.passNo
      ? T("pp_cover_no", { n: d.passNo })
      : T("pp_cover_no_none"));
    // Melody — derived from the viewer's OWN address (public recipe).
    const staff = $("ppStaff");
    if (staff) staff.innerHTML = notes ? staffSvg(notes) : "";
    setText("ppNotes", notes ? notes.map((n) => n.name).join(" · ") : "");
    refreshPlayLabel();
    // Identity fields
    setText("ppFName", displayName(d));
    setText("ppFSheet", issued && d.passNo ? T("sb_sheet_of", { n: d.passNo }) : "—");
    setText("ppFPass", issued && d.passNo ? T("pp_pass_val", { n: d.passNo }) : "—");
    setText("ppFStatus", !issued
      ? T("pp_status_no")
      : (d.hasPass ? T("pp_status_reg") : T("pp_status_held_no")));
    // Pre-issue vs full document
    show("ppJoin", !issued);
    show("ppFull", issued);
    if (!issued) return;
    // Participation record
    setText("ppTotal", String(d.total));
    setText("ppStreak", String(d.streak));
    setText("ppToday", d.checkedToday ? T("prof_today_done") : T("prof_today_pending"));
    setText("ppRefs", d.refs === null || d.refs === undefined ? "—" : String(d.refs));
    const s = d.sale || {};
    setText("ppSalePasses", s.passHeld !== undefined ? String(s.passHeld) : T("pp_sale_none"));
    let nextTxt = "";
    for (let t = 1; t <= 4; t++) {
      if (!d.badges[t]) { nextTxt = T("prof_next", { name: BADGE_NAMES[t], d: BADGE_DAYS[t] }); break; }
    }
    setText("profNext", nextTxt);
    // Soundcheck stamps — the badges as ink stamps
    const wrap = $("ppStamps");
    if (wrap) {
      wrap.innerHTML = "";
      for (let t = 1; t <= 4; t++) {
        wrap.appendChild(stampEl(BADGE_NAMES[t], BADGE_DAYS[t], !!d.badges[t], STAMP_ROTS[t - 1]));
      }
      wrap.appendChild(stampEl("OPUS MAGNUM", 14, !!d.magnum, STAMP_ROTS[4]));
    }
    // VERS ribbon
    if (!CFG.VERS_ADDRESS) {
      setText("ppVersAmt", "0");
      setText("ppVersText", T("pp_vers_soon"));
    } else if (s.vers !== undefined) {
      setText("ppVersAmt", String(s.vers));
      setText("ppVersText", T("pp_vers_note"));
    } else {
      setText("ppVersAmt", "—");
      setText("ppVersText", T("pp_vers_note"));
    }
    // Songbook line — from book-data.json by Sheet number
    const sb = $("ppSongbook");
    if (sb) {
      const hasSheet = issued && d.passNo > 0;
      sb.hidden = !hasSheet;
      if (hasSheet && d.songbook) {
        setText("ppSongbookLine", T("pp_songbook", { p: d.songbook.page, n: d.songbook.sheet }));
      }
    }
  }

  // ---- the downloadable card: canvas 1200×750, drawn from the
  // live reads at click time. NO wallet address is ever drawn. ----
  function drawCardCanvas(d, notes) {
    const W = 1200, H = 750;
    const cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    const ctx = cv.getContext("2d");
    const grad = ctx.createLinearGradient(0, 0, W * 0.4, H);
    grad.addColorStop(0, "#f8f3e4"); grad.addColorStop(0.6, "#f6f0e2"); grad.addColorStop(1, "#f2ead3");
    ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = "rgba(150,116,40,0.8)"; ctx.lineWidth = 1.5;
    ctx.strokeRect(10, 10, W - 20, H - 20);
    ctx.strokeStyle = "rgba(38,34,26,0.55)"; ctx.lineWidth = 1;
    ctx.strokeRect(15, 15, W - 30, H - 30);
    const setLS = (px) => { try { ctx.letterSpacing = px + "px"; } catch (e) {} };
    // Header
    ctx.fillStyle = "#97834f"; ctx.textBaseline = "alphabetic";
    ctx.font = "700 20px system-ui, sans-serif"; setLS(5);
    ctx.textAlign = "left"; ctx.fillText("SYMPHONY IDENTITY", 74, 96);
    ctx.font = "400 16px system-ui, sans-serif"; setLS(3);
    ctx.textAlign = "right"; ctx.fillText("MUSIC PASSPORT · RHAPSODY No. 1", W - 74, 96);
    // Name (shrinks to fit one line)
    const name = displayName(d);
    let namePx = 66;
    ctx.textAlign = "left"; setLS(1.5);
    do {
      ctx.font = namePx + "px Georgia, 'Times New Roman', serif";
      namePx -= 4;
    } while (ctx.measureText(name).width > W - 148 && namePx > 24);
    ctx.fillStyle = "#241f14";
    ctx.fillText(name, 74, 196);
    // Fields
    const field = (x, label, value) => {
      ctx.font = "600 15px system-ui, sans-serif"; setLS(2);
      ctx.fillStyle = "#97834f"; ctx.fillText(label.toUpperCase(), x, 244);
      ctx.font = "600 28px system-ui, sans-serif"; setLS(0);
      ctx.fillStyle = "#26221a"; ctx.fillText(value, x, 282);
    };
    field(74, T("pp_card_sheet"), d.passNo ? T("pp_card_no", { n: d.passNo }) : "—");
    field(480, T("pp_card_joined"), d.joinedTs ? fmtDate(d.joinedTs) : "—");
    // Staff — the card SVG geometry, scaled to the canvas
    if (notes) {
      const x0 = 74, y0 = 392, scale = (W - 148) / 1040;
      ctx.save(); ctx.translate(x0, y0); ctx.scale(scale, scale);
      ctx.strokeStyle = "#3a3644"; ctx.lineWidth = 1 / scale;
      for (const s of [2, 4, 6, 8, 10]) {
        ctx.beginPath(); ctx.moveTo(8, CY(s)); ctx.lineTo(1032, CY(s)); ctx.stroke();
      }
      ctx.beginPath(); ctx.moveTo(1020, CY(10)); ctx.lineTo(1020, CY(2)); ctx.stroke();
      ctx.fillStyle = "#3a3644"; ctx.fillRect(1025, CY(10), 3.4, CY(2) - CY(10));
      const total = notes.reduce((a, n) => a + n.beats, 0) || 8;
      const unit = (1040 - 130) / total;
      let cum = 0;
      ctx.font = "13px system-ui, sans-serif"; ctx.textAlign = "center";
      notes.forEach((n) => {
        const step = stepOf(n.midi);
        const x = 70 + cum * unit + (unit * n.beats) / 2;
        cum += n.beats;
        const y = CY(step);
        ctx.strokeStyle = "#3a3644"; ctx.lineWidth = 1 / scale;
        if (step <= 0) { ctx.beginPath(); ctx.moveTo(x - 13, CY(0)); ctx.lineTo(x + 13, CY(0)); ctx.stroke(); }
        if (step >= 12) { ctx.beginPath(); ctx.moveTo(x - 13, CY(12)); ctx.lineTo(x + 13, CY(12)); ctx.stroke(); }
        const up = step <= 5;
        const sx = up ? x + 7 : x - 7;
        const sy = up ? y - 38 : y + 38;
        ctx.strokeStyle = "#2e2a22"; ctx.lineWidth = 1.8 / scale;
        ctx.beginPath(); ctx.moveTo(sx, y); ctx.lineTo(sx, sy); ctx.stroke();
        if (n.beats === 0.5) {
          const dir = up ? 1 : -1;
          ctx.fillStyle = "#2e2a22";
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.quadraticCurveTo(sx + 14, sy + 5 * dir, sx + 11, sy + 20 * dir);
          ctx.quadraticCurveTo(sx + 9, sy + 9 * dir, sx, sy + 6 * dir);
          ctx.closePath(); ctx.fill();
        }
        ctx.save();
        ctx.translate(x, y); ctx.rotate(-18 * Math.PI / 180);
        ctx.fillStyle = "#a87f1f";
        ctx.beginPath(); ctx.ellipse(0, 0, 8, 5.6, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        ctx.fillStyle = "#8b7a4e";
        ctx.fillText(n.name, x, 122);
      });
      ctx.restore();
    }
    // Footer
    ctx.strokeStyle = "rgba(150,116,40,0.5)"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(74, 664); ctx.lineTo(W - 74, 664); ctx.stroke();
    ctx.font = "400 16px system-ui, sans-serif"; setLS(2.5);
    ctx.fillStyle = "#7d6c42";
    ctx.textAlign = "left"; ctx.fillText("symphony-opus.pages.dev", 74, 700);
    ctx.textAlign = "right"; ctx.fillText("BNB SMART CHAIN", W - 74, 700);
    setLS(0);
    // The MAESTRO stamp — Magnum holders only, card only.
    if (d.magnum) drawStamp(ctx, d);
    return cv;
  }

  function drawStamp(ctx, d) {
    const cx = 985, cy = 118, w = 308, h = 108;
    // deterministic jitter (seeded) — the raw, hand-pressed edge
    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647 - 0.5) * 3.2; };
    const jitterRect = (inset, lw, style) => {
      const x = cx - w / 2 + inset, y = cy - h / 2 + inset;
      const ww = w - inset * 2, hh = h - inset * 2, r = 10;
      ctx.strokeStyle = style; ctx.lineWidth = lw;
      ctx.beginPath();
      const pts = [];
      const seg = (x1, y1, x2, y2, n) => {
        for (let i = 0; i < n; i++) pts.push([x1 + (x2 - x1) * (i / n) + rnd(), y1 + (y2 - y1) * (i / n) + rnd()]);
      };
      seg(x + r, y, x + ww - r, y, 6); seg(x + ww, y + r, x + ww, y + hh - r, 3);
      seg(x + ww - r, y + hh, x + r, y + hh, 6); seg(x, y + hh - r, x, y + r, 3);
      pts.push([x + r, y]);
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.closePath(); ctx.stroke();
    };
    ctx.save();
    ctx.translate(cx, cy); ctx.rotate(-10 * Math.PI / 180); ctx.translate(-cx, -cy);
    ctx.globalAlpha = 0.94;
    jitterRect(0, 5, "rgba(165,42,42,0.78)");
    jitterRect(9, 2, "rgba(165,42,42,0.6)");
    ctx.fillStyle = "rgba(165,42,42,0.9)";
    ctx.textAlign = "center";
    try { ctx.letterSpacing = "6px"; } catch (e) {}
    ctx.font = "800 38px system-ui, sans-serif";
    const frag = txFragment(d.magnumTx);
    ctx.fillText("MAESTRO", cx, cy + (frag ? 2 : 13));
    if (frag) {
      try { ctx.letterSpacing = "0.5px"; } catch (e) {}
      ctx.font = "15px ui-monospace, Menlo, Consolas, monospace";
      ctx.fillText("TX " + frag, cx, cy + 30);
    }
    ctx.restore();
  }

  async function downloadCard() {
    const btn = $("ppDownloadBtn");
    if (!btn || btn.disabled || !account) return;
    btn.disabled = true;
    try {
      await load(); // fresh live reads at click time
      if (lastData && lastData.registered) {
        const notes = window.SymphonyMelody ? window.SymphonyMelody.deriveMelody(account) : null;
        const cv = drawCardCanvas(lastData, notes);
        const blob = await new Promise((r) => cv.toBlob(r, "image/png"));
        if (blob) {
          const a = document.createElement("a");
          a.href = URL.createObjectURL(blob);
          a.download = "my-passport.png";
          document.body.appendChild(a);
          a.click();
          setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
        }
      }
    } catch (e) { /* a failed download never breaks the page */ }
    btn.disabled = false;
  }

  // ---- melody playback (own address only; sound toggle gates it) ----
  function refreshPlayLabel() {
    const b = $("ppPlayBtn");
    if (!b) return;
    const playing = account && window.SymphonyMelody && window.SymphonyMelody.isPlaying();
    b.textContent = playing ? T("mel_stop") : T("mel_play");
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
  const playBtn = $("ppPlayBtn");
  if (playBtn) playBtn.addEventListener("click", () => {
    if (!account || !window.SymphonyMelody) return;
    if (window.SymphonyMelody.isPlaying()) {
      window.SymphonyMelody.stop();
      refreshPlayLabel();
      return;
    }
    if (window.SymphonySound && !window.SymphonySound.isEnabled()) {
      setText("ppSoundNote", T("sb_sound_off"));
      show("ppSoundNote", true);
      return;
    }
    show("ppSoundNote", false);
    window.SymphonyMelody.playAddress(account);
    refreshPlayLabel();
    watchPlay();
  });

  const dlBtn = $("ppDownloadBtn");
  if (dlBtn) dlBtn.addEventListener("click", downloadCard);
  const btn = $("profConnectBtn");
  if (btn) btn.addEventListener("click", connect);
  if (window.ethereum && window.ethereum.on) {
    window.ethereum.on("accountsChanged", (accs) => {
      if (window.SymphonyMelody) window.SymphonyMelody.stop();
      account = accs && accs.length ? accs[0] : null;
      lastData = null;
      load();
    });
  }
  document.addEventListener("symphony-lang-changed", () => {
    if (lastData) render();
    else if (loadFailed) setText("profNote", T("pp_error"));
    else if (!account) setText("profNote", T("prof_connect_note"));
    refreshPlayLabel();
  });
  // Silent reconnect when a wallet is already connected to this site.
  if (window.ethereum) {
    window.ethereum.request({ method: "eth_accounts" })
      .then((accs) => { if (accs && accs.length) { account = accs[0]; load(); } else setText("profNote", T("prof_connect_note")); })
      .catch(() => setText("profNote", T("prof_connect_note")));
  } else {
    setText("profNote", T("prof_connect_note"));
  }
})();
