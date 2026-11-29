// songbook.js — the SYMPHONY Songbook page.
//
// The book is laid out like a real score: one registrant per staff
// line, the player's name at the head of the line, twelve lines to a
// page. Data comes from book-data.json (built by book-gen.py from
// PreludeRegistry ownerOf + the Agent ID handle cache). Each line's
// melody is derived HERE, in the browser, from the owner's address
// via window.SymphonyMelody.deriveMelody — the same canonical recipe
// as the Your Melody card — so a line can never disagree with the
// chain. Playback reuses the site's audio engine
// (SymphonyMelody.playAddress, the "example" slot).
(function () {
  const T = (key, vars) => (window.t ? window.t(key, vars) : key);
  const $ = (id) => document.getElementById(id);
  const LINES_PER_PAGE = 12;

  let sheets = [];      // all sheets: {id, addr, name}
  let filtered = [];    // after search
  let page = 0;         // current book page (0-based), unfiltered view
  let searching = false;
  let playingAddr = null;
  let pollTimer = null;

  const book = $("sbBook");
  if (!book) return;

  function shortAddr(a) {
    return a ? a.slice(0, 6) + "…" + a.slice(-4) : "";
  }

  function displayName(s) {
    if (s.name) return s.name.includes(".") ? s.name : s.name + ".ai";
    return shortAddr(s.addr);
  }

  // ---- staff rendering -------------------------------------------------
  // Diatonic step of a midi note, C4 = 0. Staff lines sit at steps
  // 2 (E4), 4 (G4), 6 (B4), 8 (D5), 10 (F5).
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
    // closing double bar of the line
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

  // ---- rendering -------------------------------------------------------
  function lineEl(s) {
    const notes = window.SymphonyMelody ? window.SymphonyMelody.deriveMelody(s.addr) : null;
    const el = document.createElement("div");
    el.className = "line";
    const noteNames = notes ? notes.map((n) => n.name).join(" · ") : "";
    el.innerHTML =
      `<div class="line-label"><span class="line-name">${displayName(s)}</span>` +
      `<span class="line-meta">${T("sb_sheet_of", { n: s.id })} · ${shortAddr(s.addr)}</span>` +
      `<button type="button" class="line-play" data-addr="${s.addr}">${playingAddr === s.addr ? T("sb_stop") : T("sb_play")}</button></div>` +
      `<div class="line-staff">${notes ? staffSvg(notes) : ""}<div class="line-notes">${noteNames}</div></div>`;
    return el;
  }

  function renderBook() {
    book.innerHTML = "";
    const pageEl = document.createElement("div");
    pageEl.className = "book-page";
    let rows;
    if (searching) {
      rows = filtered;
      $("sbPager").hidden = true;
    } else {
      const totalPages = Math.max(1, Math.ceil(sheets.length / LINES_PER_PAGE));
      if (page >= totalPages) page = totalPages - 1;
      rows = sheets.slice(page * LINES_PER_PAGE, (page + 1) * LINES_PER_PAGE);
      $("sbPager").hidden = sheets.length === 0;
      $("sbPageInfo").textContent = T("sb_page_of", { a: page + 1, b: totalPages });
      $("sbPrev").disabled = page === 0;
      $("sbNext").disabled = page >= totalPages - 1;
    }
    for (const s of rows) pageEl.appendChild(lineEl(s));
    book.appendChild(pageEl);
    const c = $("sbCount");
    if (c) c.textContent = sheets.length ? T("sb_count", { n: sheets.length }) : "";
    $("sbNotFound").hidden = !(searching && filtered.length === 0);
    $("sbEmpty").hidden = sheets.length > 0;
  }

  function applySearch() {
    const q = ($("sbSearch").value || "").trim().toLowerCase();
    searching = q.length > 0;
    if (!searching) {
      filtered = sheets;
    } else {
      const num = q.replace(/^#/, "");
      if (/^\d+$/.test(num)) {
        // a bare number is a sheet number — exact match only
        filtered = sheets.filter((s) => String(s.id) === num);
      } else {
        filtered = sheets.filter((s) =>
          (s.name && s.name.toLowerCase().includes(q)) ||
          s.addr.toLowerCase().includes(q));
      }
    }
    renderBook();
  }

  // ---- playback --------------------------------------------------------
  function refreshPlayButtons() {
    document.querySelectorAll(".line-play").forEach((b) => {
      b.textContent = b.dataset.addr === playingAddr ? T("sb_stop") : T("sb_play");
    });
  }

  function watchPlayback() {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = setInterval(() => {
      if (playingAddr && window.SymphonyMelody && !window.SymphonyMelody.isPlaying()) {
        playingAddr = null;
        refreshPlayButtons();
        clearInterval(pollTimer);
        pollTimer = null;
      }
    }, 500);
  }

  book.addEventListener("click", (e) => {
    const btn = e.target.closest(".line-play");
    if (!btn || !window.SymphonyMelody) return;
    const addr = btn.dataset.addr;
    if (one.on) stopOneSong(false);
    if (playingAddr === addr) {
      window.SymphonyMelody.stop();
      playingAddr = null;
      refreshPlayButtons();
      return;
    }
    playingAddr = addr;
    window.SymphonyMelody.playAddress(addr);
    refreshPlayButtons();
    watchPlayback();
  });

  // ---- One Song: the whole book as a single piece -------------------
  // Every registrant's melody, played back to back from line 1 — the
  // orchestra assembled in full. Sequencing polls SymphonyMelody's
  // own playing state, so each line lasts exactly as long as its
  // arranged playback (notes + closing chord). The book follows the
  // music: the page turns to the line that is sounding and the line
  // is outlined in gold. Any line Play press takes over (the click
  // handler stops the One Song first); turning the sound off ends it.
  const one = { on: false, idx: 0, poll: null };

  function oneStatus(txt) {
    const el = $("sbOneStatus");
    if (el) el.textContent = txt || "";
  }
  function oneLabel() {
    const b = $("sbPlayAllBtn");
    if (b) b.textContent = one.on ? T("sb_stop") : "▶ " + T("sb_play_all");
  }
  function oneHighlight() {
    document.querySelectorAll(".line.playing").forEach((el) => el.classList.remove("playing"));
    if (!one.on || !sheets[one.idx]) return;
    const btn = document.querySelector('.line-play[data-addr="' + sheets[one.idx].addr + '"]');
    if (btn && btn.closest(".line")) btn.closest(".line").classList.add("playing");
  }
  function stopOneSong(finished) {
    one.on = false;
    if (one.poll) { clearInterval(one.poll); one.poll = null; }
    if (window.SymphonyMelody) window.SymphonyMelody.stop();
    playingAddr = null;
    refreshPlayButtons();
    document.querySelectorAll(".line.playing").forEach((el) => el.classList.remove("playing"));
    oneLabel();
    oneStatus(finished ? T("sb_one_done", { n: sheets.length }) : "");
  }
  function oneStep() {
    if (!one.on) return;
    if (one.idx >= sheets.length) { stopOneSong(true); return; }
    if (window.SymphonySound && !window.SymphonySound.isEnabled()) {
      stopOneSong(false);
      oneStatus(T("sb_sound_off"));
      return;
    }
    const s = sheets[one.idx];
    const targetPage = Math.floor(one.idx / LINES_PER_PAGE);
    if (targetPage !== page) { page = targetPage; renderBook(); }
    playingAddr = s.addr;
    window.SymphonyMelody.playAddress(s.addr);
    refreshPlayButtons();
    oneHighlight();
    oneStatus(T("sb_playing", { n: one.idx + 1, total: sheets.length, name: displayName(s) }));
    if (one.poll) clearInterval(one.poll);
    one.poll = setInterval(() => {
      if (!one.on) return;
      if (window.SymphonyMelody && !window.SymphonyMelody.isPlaying()) {
        clearInterval(one.poll);
        one.poll = null;
        one.idx++;
        oneStep();
      }
    }, 400);
  }
  function startOneSong() {
    if (!window.SymphonyMelody || !sheets.length) return;
    if (window.SymphonySound && !window.SymphonySound.isEnabled()) {
      oneStatus(T("sb_sound_off"));
      return;
    }
    const inp = $("sbSearch");
    if (inp) inp.value = "";
    searching = false;
    filtered = sheets;
    page = 0;
    renderBook();
    one.on = true;
    one.idx = 0;
    oneLabel();
    oneStep();
  }
  $("sbPlayAllBtn").addEventListener("click", () => {
    if (one.on) stopOneSong(false); else startOneSong();
  });
  document.addEventListener("symphony-lang-changed", oneLabel);
  oneLabel();

  // ---- wiring ----------------------------------------------------------
  $("sbPrev").addEventListener("click", () => {
    if (page > 0) { page--; renderBook(); book.scrollIntoView({ block: "start" }); }
  });
  $("sbNext").addEventListener("click", () => {
    page++; renderBook(); book.scrollIntoView({ block: "start" });
  });
  $("sbSearch").addEventListener("input", applySearch);

  function applyPlaceholder() {
    const inp = $("sbSearch");
    if (inp) inp.placeholder = T("sb_search_ph");
  }
  applyPlaceholder();
  document.addEventListener("symphony-lang-changed", () => {
    applyPlaceholder();
    renderBook();
    refreshPlayButtons();
  });

  fetch("book-data.json", { cache: "no-cache" })
    .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then((data) => {
      sheets = Array.isArray(data.sheets) ? data.sheets : [];
      filtered = sheets;
      renderBook();
    })
    .catch(() => {
      $("sbError").hidden = false;
      $("sbEmpty").hidden = true;
    });
})();
