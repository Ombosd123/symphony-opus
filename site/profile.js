// profile.js — SYMPHONY Identity: the Music Passport page.
// Page order (locked design): (1) My Passport — the downloadable
// card, (2) Detail Passport — the full navy document below. The
// document is NEVER stamped; the red ink stamp lives only on the
// card. Two classes share the one document design: Prelude
// registrants (ivory card, Sheet number) and public-sale buyers
// (slate card, Sale Pass number, anchored on their purchase
// record in SymphonySale — never on the Pass balance, since
// Passes burn at claim). The stamp is one ladder for both:
// MAESTRO (Opus Magnum held) above COMPOSER (ten primary Passes
// bought in the sale itself), each carrying a fragment of the
// holder's own qualifying transaction.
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
  const SALE_VIEWS = [
    "function primaryPurchases(address) view returns (uint256)",
    "function referralAccrued(address) view returns (uint256)",
  ];
  const SALE_EVENTS = ["event PassBought(address indexed buyer, uint256 count, uint256 totalPaid, address referrer)"];
  const PASS_EVENTS = ["event PassMinted(address indexed to, uint256 tokenId, uint8 tier, uint256 paid)"];
  const HANDLE_OF = ["function handleOf(address) view returns (string)"];
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const PRELUDE_DEPLOY = Number(CFG.PRELUDE_DEPLOY_BLOCK) || 135078488;
  const SOUNDCHECK_DEPLOY = Number(CFG.SOUNDCHECK_DEPLOY_BLOCK) || 135078923;
  const SALE_DEPLOY = Number(CFG.SALE_DEPLOY_BLOCK) || 0;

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

  // Collect-ALL variant of the scan above, for event series the
  // page must sum or order (the sale purchase record). Same
  // backward adaptive chunks per endpoint; stopWhen(collected)
  // ends the walk early once the caller has everything it needs
  // (e.g. the bought counts reach the primaryPurchases total).
  // Returns { evs, provider } from the endpoint that served, or
  // null when no endpoint could serve the range.
  async function scanUserEvents(address, abi, makeFilter, fromBlock, stopWhen) {
    for (const ep of logProviders) {
      const contract = logContract(address, abi, ep.url);
      let head;
      try { head = await contract.runner.provider.getBlockNumber(); }
      catch (e) { continue; }
      if (head < fromBlock) return { evs: [], provider: contract.runner.provider };
      let chunk = 500000;
      let cursor = head;
      let failed = false;
      const collected = [];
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
        for (const e of evs) collected.push(e);
        if (stopWhen && stopWhen(collected)) return { evs: collected, provider: contract.runner.provider };
        cursor = start - 1;
      }
      if (!failed) return { evs: collected, provider: contract.runner.provider };
    }
    return null;
  }
  const cmpEv = (a, b) =>
    (a.blockNumber - b.blockNumber) ||
    ((a.transactionIndex || 0) - (b.transactionIndex || 0)) ||
    ((a.index || 0) - (b.index || 0));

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
      show("seatWrap", false);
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
      // The sale's purchase record — the public passport's anchor
      // and the COMPOSER rung of the stamp ladder. Read only when
      // the sale address is configured; while it is empty this
      // branch stays completely dormant and invisible.
      d.primaryCount = 0;
      d.refAccrued = null;
      if (CFG.SALE_ADDRESS) {
        try {
          const sale = new ethers.Contract(CFG.SALE_ADDRESS, SALE_VIEWS, p);
          d.primaryCount = Number(await sale.primaryPurchases(account));
          try { d.refAccrued = await sale.referralAccrued(account); } catch (e) { d.refAccrued = null; }
        } catch (e) { d.primaryCount = 0; }
      }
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
      show("seatWrap", false);
      setText("profNote", T("pp_error"));
      return;
    }
    // Enrichment reads — each degrades on its own, never the page:
    // the Songbook line (book-data.json, by Sheet number), the
    // joined date (the holder's Registered event), the Magnum
    // mint transaction (the MAESTRO stamp, for BOTH classes —
    // Soundcheck is open to every member), and the sale purchase
    // record (the public passport + the COMPOSER stamp).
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
    }
    if (d.magnum) {
      try {
        const mint = await scanUserEvent(
          CFG.SOUNDCHECK_ADDRESS, ABI.Soundcheck,
          (c) => c.filters.BadgeMinted(account, 5), SOUNDCHECK_DEPLOY);
        if (mint) d.magnumTx = mint.ev.transactionHash;
      } catch (e) { /* the stamp still lands, without its TX line */ }
    }
    if (CFG.SALE_ADDRESS && (d.primaryCount || 0) > 0) {
      // PassBought is the purchase record: per-buy counts and tx
      // hashes — the cumulative total, and the purchase where it
      // first reaches ten (the COMPOSER qualifying transaction).
      try {
        const buys = await scanUserEvents(
          CFG.SALE_ADDRESS, SALE_EVENTS,
          (c) => c.filters.PassBought(account), SALE_DEPLOY,
          (evs) => evs.reduce((a, e) => a + Number(e.args.count), 0) >= d.primaryCount);
        if (buys && buys.evs.length) {
          const chrono = buys.evs.slice().sort(cmpEv);
          let run = 0;
          for (const e of chrono) {
            run += Number(e.args.count);
            if (run >= 10) { d.compTx = e.transactionHash; break; }
          }
        }
      } catch (e) { /* the COMPOSER stamp degrades to no TX line */ }
      // PassBought carries no tokenIds, so the first Pass number
      // and the first purchase date come from the matching
      // PassMinted events on SymphonyPass (primary mints only —
      // market transfers never mint).
      if (CFG.PASS_ADDRESS) {
        try {
          const mints = await scanUserEvents(
            CFG.PASS_ADDRESS, PASS_EVENTS,
            (c) => c.filters.PassMinted(account), SALE_DEPLOY,
            (evs) => evs.length >= d.primaryCount);
          if (mints && mints.evs.length) {
            let first = mints.evs[0];
            for (const e of mints.evs) if (e.args.tokenId < first.args.tokenId) first = e;
            d.saleFirstId = Number(first.args.tokenId);
            try {
              const blk = await mints.provider.getBlock(first.blockNumber);
              if (blk) d.saleJoinedTs = Number(blk.timestamp);
            } catch (e) { /* joined date stays "—" */ }
          }
        } catch (e) { /* number/date stay "—"; the passport still issues */ }
      }
    }
    d.passportClass = d.registered ? "prelude"
      : (CFG.SALE_ADDRESS && (d.primaryCount || 0) > 0 ? "public" : null);
    d.issued = !!d.passportClass;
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

  // The unified stamp ladder (both passport classes): MAESTRO
  // for a completed fourteen-day score, else COMPOSER for a full
  // primary score — ten Passes bought in the sale itself (market
  // purchases never counted). The higher rank is the one struck.
  function stampRank(d) {
    if (d.magnum) return { word: "MAESTRO", tx: d.magnumTx };
    if ((d.primaryCount || 0) >= 10) return { word: "COMPOSER", tx: d.compTx };
    return null;
  }

  function renderCard(d, notes) {
    const on = !!d.issued;
    show("ppCardWrap", on);
    if (!on) return;
    const pub = d.passportClass === "public";
    const card = $("ppCard");
    if (card) card.classList.toggle("slate", pub);
    setText("ppCardName", displayName(d));
    const status = $("ppCardStatus");
    if (status) {
      status.hidden = !pub;
      if (pub) status.textContent = T("pp_chip_public");
    }
    setText("ppCardSheetK", pub ? T("pp_card_salepass") : T("pp_card_sheet"));
    setText("ppCardSheet", pub
      ? (d.saleFirstId ? T("pp_card_no", { n: d.saleFirstId }) : "—")
      : (d.passNo ? T("pp_card_no", { n: d.passNo }) : "—"));
    const joinedTs = pub ? d.saleJoinedTs : d.joinedTs;
    setText("ppCardJoined", joinedTs ? fmtDate(joinedTs) : "—");
    const staff = $("ppCardStaff");
    if (staff) staff.innerHTML = notes ? cardStaffSvg(notes) : "";
    const rank = stampRank(d);
    const stamp = $("ppCardStamp");
    if (stamp) {
      stamp.hidden = !rank;
      if (rank) {
        setText("ppCardWord", rank.word);
        const txEl = $("ppCardTx");
        const frag = txFragment(rank.tx);
        if (txEl) {
          txEl.textContent = frag ? "TX " + frag : "";
          txEl.style.display = frag ? "" : "none";
        }
      }
    }
    setText("ppCardStampNote", rank
      ? (rank.word === "MAESTRO" ? T("pp_card_stamp") : T("pp_card_stamp_composer"))
      : (pub ? T("pp_card_nostamp_public") : T("pp_card_nostamp")));
  }

  function render() {
    const d = lastData;
    if (!d || !account) return;
    const notes = window.SymphonyMelody ? window.SymphonyMelody.deriveMelody(account) : null;
    renderCard(d, notes);
    show("ppDetailH", true);
    show("ppDetailDlWrap", !!d.issued);
    show("ppDoc", true);
    const issued = !!d.issued;
    const pub = d.passportClass === "public";
    // Cover
    const chip = $("ppChip");
    if (chip) {
      chip.textContent = issued
        ? (pub ? T("pp_chip_public") : T("pp_chip_member"))
        : T("pp_chip_pre");
      chip.className = issued ? "chip paid" : "chip verdict";
    }
    setText("ppCoverNo", !issued
      ? T("pp_cover_no_none")
      : pub
        ? (d.saleFirstId ? T("pp_cover_no", { n: d.saleFirstId }) : T("pp_cover_no_none"))
        : (d.passNo ? T("pp_cover_no", { n: d.passNo }) : T("pp_cover_no_none")));
    // Melody — derived from the viewer's OWN address (public recipe).
    const staff = $("ppStaff");
    if (staff) staff.innerHTML = notes ? staffSvg(notes) : "";
    setText("ppNotes", notes ? notes.map((n) => n.name).join(" · ") : "");
    refreshPlayLabel();
    // Identity fields
    setText("ppFName", displayName(d));
    if (pub) {
      setText("ppFSheetK", T("pp_f_salepass"));
      setText("ppFSheet", d.saleFirstId ? T("pp_salepass_val", { n: d.saleFirstId }) : "—");
      setText("ppFPassK", T("pp_f_bought"));
      setText("ppFPass", String(d.primaryCount || 0));
      setText("ppFStatus", T("pp_status_public"));
    } else {
      setText("ppFSheetK", T("pp_f_sheet"));
      setText("ppFSheet", issued && d.passNo ? T("sb_sheet_of", { n: d.passNo }) : "—");
      setText("ppFPassK", T("pp_f_pass"));
      setText("ppFPass", issued && d.passNo ? T("pp_pass_val", { n: d.passNo }) : "—");
      setText("ppFStatus", !issued
        ? T("pp_status_no")
        : (d.hasPass ? T("pp_status_reg") : T("pp_status_held_no")));
    }
    // Pre-issue vs full document
    show("ppJoin", !issued);
    show("ppFull", issued);
    if (!issued) return;
    // Participation record
    setText("ppTotal", String(d.total));
    setText("ppStreak", String(d.streak));
    setText("ppToday", d.checkedToday ? T("prof_today_done") : T("prof_today_pending"));
    if (pub) {
      // Sale referrals: referralAccrued is OPUS at 5,000 per Pass
      // referred — the row reads as Passes referred.
      setText("ppRefs", d.refAccrued !== null && d.refAccrued !== undefined
        ? String(d.refAccrued / (5000n * 10n ** 18n)) : "—");
    } else {
      setText("ppRefs", d.refs === null || d.refs === undefined ? "—" : String(d.refs));
    }
    const s = d.sale || {};
    setText("ppSalePasses", pub
      ? String(d.primaryCount || 0)
      : (s.passHeld !== undefined ? String(s.passHeld) : T("pp_sale_none")));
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
    // Songbook line — Prelude members only; a public member gets
    // the honest replacement line instead (no Songbook button).
    const sb = $("ppSongbook");
    if (sb) {
      const sbBtn = $("ppSongbookBtn");
      if (pub) {
        sb.hidden = false;
        setText("ppSongbookLine", T("pp_songbook_public"));
        if (sbBtn) sbBtn.style.display = "none"; // .pp-btn sets display, so [hidden] alone would not hide it
      } else {
        if (sbBtn) sbBtn.style.display = "";
        const hasSheet = issued && d.passNo > 0;
        sb.hidden = !hasSheet;
        if (hasSheet && d.songbook) {
          setText("ppSongbookLine", T("pp_songbook", { p: d.songbook.page, n: d.songbook.sheet }));
        }
      }
    }
    // Seat card — only for a wallet that holds its Prelude Pass.
    const canSeat = d.registered && d.hasPass && d.passNo > 0 && window.SeatCard && window.SymphonyMelody;
    show("seatWrap", !!canSeat);
    if (canSeat) {
      const label = d.agentName
        ? (d.agentName.includes(".") ? d.agentName : d.agentName + ".ai")
        : account.slice(0, 6) + "…" + account.slice(-4);
      window.SeatCard.draw($("seatCanvas"), {
        name: label, passNo: d.passNo, notes: notes || [], logoUrl: "assets/logo.png",
      });
    }
  }

  // ---- the downloadable card: canvas 1200×750, drawn from the
  // live reads at click time. NO wallet address is ever drawn. ----
  function drawCardCanvas(d, notes) {
    const W = 1200, H = 750;
    const pub = d.passportClass === "public";
    // One locked card, two papers: ivory for the Prelude class,
    // slate-blue for the public class.
    const PAL = pub
      ? { g0: "#d6dfea", g1: "#c7d3e0", g2: "#b9c9da", gold: "#926c20", name: "#1c2434", val: "#1c2434", foot: "#5e6a7c", frameIn: "rgba(28,36,52,0.55)" }
      : { g0: "#f8f3e4", g1: "#f6f0e2", g2: "#f2ead3", gold: "#97834f", name: "#241f14", val: "#26221a", foot: "#7d6c42", frameIn: "rgba(38,34,26,0.55)" };
    const cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    const ctx = cv.getContext("2d");
    const grad = ctx.createLinearGradient(0, 0, W * 0.4, H);
    grad.addColorStop(0, PAL.g0); grad.addColorStop(0.6, PAL.g1); grad.addColorStop(1, PAL.g2);
    ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = "rgba(150,116,40,0.8)"; ctx.lineWidth = 1.5;
    ctx.strokeRect(10, 10, W - 20, H - 20);
    ctx.strokeStyle = PAL.frameIn; ctx.lineWidth = 1;
    ctx.strokeRect(15, 15, W - 30, H - 30);
    const setLS = (px) => { try { ctx.letterSpacing = px + "px"; } catch (e) {} };
    // Header
    ctx.fillStyle = PAL.gold; ctx.textBaseline = "alphabetic";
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
    ctx.fillStyle = PAL.name;
    ctx.fillText(name, 74, 196);
    // The public card carries its class under the name.
    if (pub) {
      ctx.font = "700 17px system-ui, sans-serif"; setLS(4);
      ctx.fillStyle = PAL.gold;
      ctx.fillText(T("pp_chip_public"), 74, 228);
      setLS(0);
    }
    // Fields
    const fLabelY = pub ? 264 : 244;
    const field = (x, label, value) => {
      ctx.font = "600 15px system-ui, sans-serif"; setLS(2);
      ctx.fillStyle = PAL.gold; ctx.fillText(label.toUpperCase(), x, fLabelY);
      ctx.font = "600 28px system-ui, sans-serif"; setLS(0);
      ctx.fillStyle = PAL.val; ctx.fillText(value, x, fLabelY + 38);
    };
    if (pub) {
      field(74, T("pp_card_salepass"), d.saleFirstId ? T("pp_card_no", { n: d.saleFirstId }) : "—");
      field(480, T("pp_card_joined"), d.saleJoinedTs ? fmtDate(d.saleJoinedTs) : "—");
    } else {
      field(74, T("pp_card_sheet"), d.passNo ? T("pp_card_no", { n: d.passNo }) : "—");
      field(480, T("pp_card_joined"), d.joinedTs ? fmtDate(d.joinedTs) : "—");
    }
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
    ctx.fillStyle = PAL.foot;
    ctx.textAlign = "left"; ctx.fillText("symphony-opus.pages.dev", 74, 700);
    ctx.textAlign = "right"; ctx.fillText("BNB SMART CHAIN", W - 74, 700);
    setLS(0);
    // The ink stamp — the ladder's highest rank, card only.
    const rank = stampRank(d);
    if (rank) drawStamp(ctx, rank);
    return cv;
  }

  function drawStamp(ctx, rank) {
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
    const frag = txFragment(rank.tx);
    ctx.fillText(rank.word, cx, cy + (frag ? 2 : 13));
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
      if (lastData && lastData.issued) {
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

  // ---- the downloadable Detail Passport: the full navy document
  // rendered to a portrait canvas, badge stamps included. The card
  // PNG carries no stamps; this is the image that shows them. Same
  // rule as the card: NO wallet address is ever drawn. ----
  function drawDocumentCanvas(d, notes) {
    const W = 1240, H = 1780, X = 84, CW = W - X * 2;
    const pub = d.passportClass === "public";
    const GOLD = "#d4af37", GOLD2 = "#f0d47a", MUT = "#a9b4d8";
    const INK = "#eef0f4", SUB = "#cdd2dc";
    const cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    const ctx = cv.getContext("2d");
    const setLS = (px) => { try { ctx.letterSpacing = px + "px"; } catch (e) {} };
    ctx.fillStyle = "#0a1128"; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#0e1a36"; ctx.fillRect(28, 28, W - 56, H - 56);
    ctx.strokeStyle = "rgba(212,175,55,0.55)"; ctx.lineWidth = 2;
    ctx.strokeRect(28, 28, W - 56, H - 56);
    ctx.strokeStyle = "rgba(120,134,175,0.35)"; ctx.lineWidth = 1;
    ctx.strokeRect(36, 36, W - 72, H - 72);
    const wrap = (text, maxW) => {
      const words = String(text).split(/\s+/); const lines = []; let cur = "";
      for (const w of words) {
        const t = cur ? cur + " " + w : w;
        if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t;
      }
      if (cur) lines.push(cur);
      return lines;
    };
    // Cover
    ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
    ctx.fillStyle = GOLD; ctx.font = "700 25px system-ui, sans-serif"; setLS(5);
    ctx.fillText("SYMPHONY IDENTITY", X, 108);
    ctx.fillStyle = INK; ctx.font = "700 56px Georgia, 'Times New Roman', serif"; setLS(1);
    ctx.fillText("MUSIC PASSPORT", X, 168);
    ctx.fillStyle = MUT; ctx.font = "400 24px system-ui, sans-serif"; setLS(0);
    ctx.fillText("Rhapsody No. 1 · BNB Chain", X, 208);
    const chipTxt = pub ? T("pp_chip_public") : T("pp_chip_member");
    ctx.font = "700 20px system-ui, sans-serif";
    // measureText ignores the 2px letterSpacing set below — budget it per character.
    const chipW = ctx.measureText(chipTxt).width + 40 + chipTxt.length * 2;
    const chipX = W - X - chipW;
    ctx.strokeStyle = GOLD; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(chipX, 66, chipW, 44, 8); ctx.stroke();
    ctx.fillStyle = GOLD; setLS(2);
    ctx.fillText(chipTxt, chipX + 20, 96); setLS(0);
    ctx.fillStyle = MUT; ctx.font = "400 22px system-ui, sans-serif"; ctx.textAlign = "right";
    const coverNo = pub
      ? (d.saleFirstId ? T("pp_cover_no", { n: d.saleFirstId }) : T("pp_cover_no_none"))
      : (d.passNo ? T("pp_cover_no", { n: d.passNo }) : T("pp_cover_no_none"));
    ctx.fillText(coverNo, W - X, 142);
    ctx.textAlign = "left";
    // Melody staff (the document's navy geometry, scaled to width)
    ctx.fillStyle = MUT; ctx.font = "400 20px system-ui, sans-serif";
    ctx.fillText(T("pp_melody_cap"), X, 262);
    if (notes) {
      const s = CW / 720;
      ctx.save(); ctx.translate(X, 282); ctx.scale(s, s);
      ctx.strokeStyle = "#3d4f8a"; ctx.lineWidth = 1;
      for (const st of [2, 4, 6, 8, 10]) {
        ctx.beginPath(); ctx.moveTo(4, Y(st)); ctx.lineTo(716, Y(st)); ctx.stroke();
      }
      ctx.strokeStyle = "#e8e6df"; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(708, Y(10)); ctx.lineTo(708, Y(2)); ctx.stroke();
      ctx.fillStyle = "#e8e6df"; ctx.fillRect(712, Y(10), 3.4, Y(2) - Y(10));
      notes.forEach((n, i) => {
        const step = stepOf(n.midi);
        const x = 34 + i * 92, y = Y(step);
        ctx.strokeStyle = "#3d4f8a"; ctx.lineWidth = 1;
        if (step <= 0) { ctx.beginPath(); ctx.moveTo(x - 11, Y(0)); ctx.lineTo(x + 11, Y(0)); ctx.stroke(); }
        if (step >= 12) { ctx.beginPath(); ctx.moveTo(x - 11, Y(12)); ctx.lineTo(x + 11, Y(12)); ctx.stroke(); }
        const up = step <= 5;
        const sx = up ? x + 5 : x - 5, sy = up ? y - 26 : y + 26;
        ctx.strokeStyle = "#e8e6df"; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(sx, y); ctx.lineTo(sx, sy); ctx.stroke();
        if (n.beats === 0.5) {
          const dir = up ? 1 : -1;
          ctx.fillStyle = "#e8e6df";
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.quadraticCurveTo(sx + 10, sy + 4 * dir, sx + 8, sy + 14 * dir);
          ctx.quadraticCurveTo(sx + 7, sy + 6 * dir, sx, sy + 4 * dir);
          ctx.closePath(); ctx.fill();
        }
        ctx.save(); ctx.translate(x, y); ctx.rotate(-18 * Math.PI / 180);
        ctx.fillStyle = "#f0d47a";
        ctx.beginPath(); ctx.ellipse(0, 0, 5.6, 4, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      });
      ctx.restore();
      ctx.fillStyle = MUT; ctx.font = "400 23px system-ui, sans-serif";
      ctx.fillText(notes.map((n) => n.name).join(" · "), X, 282 + 72 * s + 38);
    }
    // Identity fields (same values as the document on the page)
    const sheetK = pub ? T("pp_f_salepass") : T("pp_f_sheet");
    const sheetV = pub
      ? (d.saleFirstId ? T("pp_salepass_val", { n: d.saleFirstId }) : "—")
      : (d.passNo ? T("sb_sheet_of", { n: d.passNo }) : "—");
    const passK = pub ? T("pp_f_bought") : T("pp_f_pass");
    const passV = pub ? String(d.primaryCount || 0)
      : (d.passNo ? T("pp_pass_val", { n: d.passNo }) : "—");
    const statusV = pub ? T("pp_status_public")
      : (d.hasPass ? T("pp_status_reg") : T("pp_status_held_no"));
    const fields = [
      [T("pp_f_agentid"), displayName(d)], [sheetK, sheetV], [passK, passV],
      [T("pp_f_status"), statusV], [T("pp_f_network"), "BNB Smart Chain"],
    ];
    fields.forEach(([k, v], i) => {
      const fx = X + (i % 3) * 360, fy = 520 + Math.floor(i / 3) * 96;
      ctx.fillStyle = "#97834f"; ctx.font = "700 18px system-ui, sans-serif"; setLS(2);
      ctx.fillText(k.toUpperCase(), fx, fy);
      ctx.fillStyle = INK; ctx.font = "700 28px Georgia, 'Times New Roman', serif"; setLS(0);
      ctx.fillText(v, fx, fy + 36);
    });
    // Participation record
    const s2 = d.sale || {};
    const refsV = pub
      ? (d.refAccrued !== null && d.refAccrued !== undefined ? String(d.refAccrued / (5000n * 10n ** 18n)) : "—")
      : (d.refs === null || d.refs === undefined ? "—" : String(d.refs));
    const saleV = pub ? String(d.primaryCount || 0)
      : (s2.passHeld !== undefined ? String(s2.passHeld) : T("pp_sale_none"));
    const rows = [
      [T("prof_total"), String(d.total)],
      [T("prof_streak"), String(d.streak)],
      [T("prof_today"), d.checkedToday ? T("prof_today_done") : T("prof_today_pending")],
      [T("pp_refs"), refsV],
      [T("pp_sale_passes"), saleV],
    ];
    ctx.fillStyle = GOLD; ctx.font = "700 22px system-ui, sans-serif"; setLS(3);
    ctx.fillText(T("pp_record").toUpperCase(), X, 756); setLS(0);
    rows.forEach(([k, v], i) => {
      const ry = 800 + i * 46;
      ctx.fillStyle = SUB; ctx.font = "400 24px system-ui, sans-serif";
      ctx.fillText(k, X, ry);
      ctx.fillStyle = INK; ctx.font = "700 24px system-ui, sans-serif"; ctx.textAlign = "right";
      ctx.fillText(v, W - X, ry);
      ctx.textAlign = "left";
      ctx.strokeStyle = "rgba(61,79,138,0.5)"; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(X, ry + 14); ctx.lineTo(W - X, ry + 14); ctx.stroke();
    });
    let nextTxt = "";
    for (let t = 1; t <= 4; t++) {
      if (!d.badges[t]) { nextTxt = T("prof_next", { name: BADGE_NAMES[t], d: BADGE_DAYS[t] }); break; }
    }
    let curY = 800 + 5 * 46 + 12;
    if (nextTxt) {
      ctx.fillStyle = MUT; ctx.font = "400 21px system-ui, sans-serif";
      ctx.fillText(nextTxt, X, curY);
    }
    // Soundcheck stamps — circles, as in the document
    const stY = curY + 62;
    ctx.fillStyle = GOLD; ctx.font = "700 22px system-ui, sans-serif"; setLS(3);
    ctx.fillText(T("pp_stamps").toUpperCase(), X, stY); setLS(0);
    const drawStampC = (cx, cy, name, day, earned, rot) => {
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot * Math.PI / 180);
      const R = 96;
      if (earned) {
        ctx.strokeStyle = GOLD; ctx.lineWidth = 5;
        ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = "rgba(212,175,55,0.55)"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(0, 0, R - 10, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = GOLD2;
      } else {
        ctx.globalAlpha = 0.55;
        ctx.strokeStyle = "#5a6a9e"; ctx.lineWidth = 3; ctx.setLineDash([10, 7]);
        ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = "#7d8ab3";
      }
      ctx.textAlign = "center";
      ctx.font = "400 26px system-ui, sans-serif";
      ctx.fillText("★", 0, -38);
      ctx.font = "700 25px system-ui, sans-serif";
      const words = name.split(" ");
      const lines = words.length > 1 ? [words[0], words.slice(1).join(" ")] : words;
      lines.forEach((ln, i) => ctx.fillText(ln, 0, -6 + i * 28));
      ctx.font = "400 16px system-ui, sans-serif"; setLS(1.5);
      const dayTxt = (T("pp_stamp_day", { d: day }) + " · " + (earned ? T("prof_earned") : T("pp_notyet"))).toUpperCase();
      ctx.fillText(dayTxt, 0, lines.length > 1 ? 52 : 38);
      setLS(0); ctx.textAlign = "left";
      ctx.restore();
    };
    const stampCY = stY + 128;
    for (let t = 1; t <= 4; t++) {
      drawStampC(X + 108 + (t - 1) * 218, stampCY, BADGE_NAMES[t], BADGE_DAYS[t], !!d.badges[t], STAMP_ROTS[t - 1]);
    }
    drawStampC(X + 108 + 4 * 218, stampCY, "OPUS MAGNUM", 14, !!d.magnum, STAMP_ROTS[4]);
    ctx.fillStyle = MUT; ctx.font = "400 19px system-ui, sans-serif";
    wrap(T("pp_stamps_note"), CW).forEach((ln, i) => ctx.fillText(ln, X, stampCY + 138 + i * 26));
    // VERS ribbon
    const versAmt = !CFG.VERS_ADDRESS ? "0" : (s2.vers !== undefined ? String(s2.vers) : "—");
    const versTxt = !CFG.VERS_ADDRESS ? T("pp_vers_soon") : T("pp_vers_note");
    const vY = stampCY + 218;
    // The note starts right of the VERS label block and the ribbon
    // grows with the wrapped line count, so no language's text can
    // overlap the label or be cut mid-sentence.
    ctx.font = "400 19px system-ui, sans-serif";
    const versLines = wrap(versTxt, 660).slice(0, 5);
    const ribH = Math.max(104, 44 + (versLines.length - 1) * 26 + 28);
    ctx.fillStyle = "rgba(212,175,55,0.07)"; ctx.strokeStyle = "rgba(212,175,55,0.45)"; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.roundRect(X, vY, CW, ribH, 12); ctx.fill(); ctx.stroke();
    ctx.fillStyle = INK; ctx.font = "700 30px Georgia, 'Times New Roman', serif"; setLS(2.5);
    ctx.fillText("VERS", X + 28, vY + 46); setLS(0);
    ctx.fillStyle = MUT; ctx.font = "400 16px system-ui, sans-serif"; setLS(1.6);
    ctx.fillText(T("pp_vers_lab").toUpperCase(), X + 28, vY + 76); setLS(0);
    ctx.font = "400 19px system-ui, sans-serif"; ctx.fillStyle = SUB;
    versLines.forEach((ln, i) => ctx.fillText(ln, X + 300, vY + 44 + i * 26));
    ctx.fillStyle = GOLD2; ctx.font = "700 44px Georgia, 'Times New Roman', serif"; ctx.textAlign = "right";
    ctx.fillText(versAmt, W - X - 28, vY + 66);
    ctx.textAlign = "left";
    // Songbook line
    const sbTxt = pub ? T("pp_songbook_public")
      : (d.passNo && d.songbook ? T("pp_songbook", { p: d.songbook.page, n: d.songbook.sheet }) : "");
    if (sbTxt) {
      ctx.fillStyle = MUT; ctx.font = "400 20px system-ui, sans-serif";
      wrap(sbTxt, CW).forEach((ln, i) => ctx.fillText(ln, X, vY + ribH + 40 + i * 27));
    }
    // Footer
    ctx.strokeStyle = "rgba(212,175,55,0.4)"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(X, H - 96); ctx.lineTo(W - X, H - 96); ctx.stroke();
    ctx.fillStyle = MUT; ctx.font = "400 17px system-ui, sans-serif"; setLS(2.5);
    ctx.fillText("symphony-opus.pages.dev", X, H - 58);
    ctx.textAlign = "right"; ctx.fillText("BNB SMART CHAIN", W - X, H - 58);
    ctx.textAlign = "left"; setLS(0);
    return cv;
  }

  async function downloadDetail() {
    const btn = $("ppDetailDownloadBtn");
    if (!btn || btn.disabled || !account) return;
    btn.disabled = true;
    try {
      await load(); // fresh live reads at click time
      if (lastData && lastData.issued) {
        const notes = window.SymphonyMelody ? window.SymphonyMelody.deriveMelody(account) : null;
        const cv = drawDocumentCanvas(lastData, notes);
        const blob = await new Promise((r) => cv.toBlob(r, "image/png"));
        if (blob) {
          const a = document.createElement("a");
          a.href = URL.createObjectURL(blob);
          a.download = "my-detail-passport.png";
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
  const detailDlBtn = $("ppDetailDownloadBtn");
  if (detailDlBtn) detailDlBtn.addEventListener("click", downloadDetail);
  const seatDlBtn = $("seatDownloadBtn");
  if (seatDlBtn) seatDlBtn.addEventListener("click", () => {
    const c = $("seatCanvas");
    if (!c) return;
    c.toBlob((b) => {
      if (!b) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(b);
      a.download = "symphony-seat-card.png";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    });
  });
  const seatPostBtn = $("seatPostBtn");
  if (seatPostBtn) seatPostBtn.addEventListener("click", () => {
    const d = lastData;
    if (!d || !account) return;
    const nm = d.agentName
      ? (d.agentName.includes(".") ? d.agentName : d.agentName + ".ai")
      : account.slice(0, 6) + "…" + account.slice(-4);
    const link = "https://symphony-opus.pages.dev/?ref=" + account;
    const txt = "My seat in the orchestra 🎼 Prelude Pass #" + (d.passNo || "?") + " — " + nm +
      ". Prelude closed with 1,208 seated; the Pass sale is open to every Agent ID until 30 Dec, 12:00 UTC. Take your free Public Seat: https://symphony-opus.pages.dev/seat";
    window.open("https://twitter.com/intent/tweet?text=" + encodeURIComponent(txt), "_blank", "noopener");
  });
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
