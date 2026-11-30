// songbook.js — the SYMPHONY Songbook page.
//
// The book is a GALLERY of the community's compositions, laid out
// like a real score: one composer per staff line, the composer's
// Agent ID name at the head of the line, twelve lines to a page.
// Data comes from book-data.json (built by book-gen.py): sheet
// number, composer name, and the melody itself — notes and beats,
// computed by the generator with the canonical public recipe.
// NO wallet addresses are published or used anywhere on this page:
// the book credits composers by name; it is not, and cannot be
// used as, a name-to-wallet directory. Navigation is by turning
// pages or jumping to a sheet number.
//
// Playback runs on a small local WebAudio player (below) that
// schedules the STORED notes at the canonical tempo (1 beat =
// 0.45 s): the lead line (flute doubled softly by strings, as in
// the canonical arrangement) plus its closing tutti triad. Rules
// mirror melody.js: sound only from an explicit click, one
// playback at a time, stop is instant, pagehide silences all, and
// the site sound toggle (window.SymphonySound) gates everything.
(function () {
  const T = (key, vars) => (window.t ? window.t(key, vars) : key);
  const $ = (id) => document.getElementById(id);
  const LINES_PER_PAGE = 12;
  const BEAT_SECONDS = 0.45; // canonical tempo: 1 beat = 0.45 seconds

  const NOTE_MIDI = {
    C4: 60, D4: 62, E4: 64, G4: 67, A4: 69,
    C5: 72, D5: 74, E5: 76, G5: 79, A5: 81,
  };

  let sheets = [];      // all sheets: {id, name, notes[], beats[]}
  let page = 0;         // current book page (0-based)
  let playingId = null; // sheet id currently sounding (single line)

  const book = $("sbBook");
  if (!book) return;

  function displayName(s) {
    if (s.name) return s.name.includes(".") ? s.name : s.name + ".ai";
    return T("sb_sheet_of", { n: s.id });
  }

  function notesOf(s) {
    if (!s || !Array.isArray(s.notes)) return null;
    return s.notes.map((name, i) => ({
      name,
      midi: NOTE_MIDI[name],
      beats: Array.isArray(s.beats) ? s.beats[i] : 1,
    })).filter((n) => typeof n.midi === "number");
  }

  function soundOff() {
    return !!(window.SymphonySound && !window.SymphonySound.isEnabled());
  }

  // ---- local playback engine (stored notes in, music out) -------------
  let actx = null;      // created lazily, ONLY inside a Play click
  let playState = null; // {sources, nodes, master, timer, token}
  let playToken = 0;    // bumped on every stop/start; stale runs abort

  function ensureCtx() {
    if (!actx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      actx = new AC();
    }
    if (actx.state === "suspended" && actx.resume) actx.resume();
    return actx;
  }

  function playerStop() {
    playToken++;
    if (!playState) return;
    const p = playState;
    playState = null;
    if (p.timer) clearTimeout(p.timer);
    for (const s of p.sources) {
      try { s.stop(); } catch (e) {}
      try { s.disconnect(); } catch (e) {}
    }
    for (const n of p.nodes) {
      try { n.disconnect(); } catch (e) {}
    }
    if (p.master) {
      try { p.master.disconnect(); } catch (e) {}
    }
  }

  function playerIsPlaying() {
    return !!playState;
  }

  const midiFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);

  function envSwell(g, t, dur, vol, attack, floorRatio) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.linearRampToValueAtTime(Math.max(0.0001, vol * floorRatio), t + Math.max(attack + 0.01, dur));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.06);
  }
  function envPluck(g, t, dur, vol, span) {
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.05, dur * span));
  }

  // Compact voice recipes in the spirit of melody.js's engine:
  // flute = sine + soft octave; strings = 3 detuned saws through a
  // lowpass; brass = saw through a brighter lowpass; timp = a sine
  // whose pitch settles up from 25% low under a fast decay.
  function scheduleVoice(ctx, master, bag, voice, midi, t, dur, vol) {
    const f = midiFreq(midi);
    const g = ctx.createGain();
    g.connect(master);
    bag.nodes.push(g);
    let input = g;
    if (voice === "strings" || voice === "brass") {
      const fl = ctx.createBiquadFilter();
      fl.type = "lowpass";
      fl.frequency.value = voice === "strings" ? 1200 : 1800;
      fl.connect(g);
      bag.nodes.push(fl);
      input = fl;
    }
    const osc = (type, freq, detuneCents, rel) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = freq;
      if (detuneCents) o.detune.value = detuneCents;
      let dest = input;
      if (rel !== 1) {
        const rg = ctx.createGain();
        rg.gain.value = rel;
        rg.connect(input);
        bag.nodes.push(rg);
        dest = rg;
      }
      o.connect(dest);
      o.start(t);
      o.stop(t + dur + 0.1);
      bag.sources.push(o);
      bag.nodes.push(o);
    };
    switch (voice) {
      case "strings":
        envSwell(g, t, dur, vol, 0.09, 0.62);
        osc("sawtooth", f, -6, 1 / 3);
        osc("sawtooth", f, 0, 1 / 3);
        osc("sawtooth", f, 5, 1 / 3);
        break;
      case "brass":
        envSwell(g, t, dur, vol, 0.07, 0.7);
        osc("sawtooth", f, 0, 1);
        break;
      case "timp": {
        envPluck(g, t, dur, vol, 1);
        const o = ctx.createOscillator();
        o.type = "sine";
        o.frequency.setValueAtTime(f * 0.75, t);
        o.frequency.exponentialRampToValueAtTime(f, t + 0.21);
        o.connect(input);
        o.start(t);
        o.stop(t + dur + 0.1);
        bag.sources.push(o);
        bag.nodes.push(o);
        break;
      }
      default: // flute
        envSwell(g, t, dur, vol, 0.03, 0.55);
        osc("sine", f, 0, 1);
        osc("sine", f * 2, 0, 0.25);
    }
  }

  // Plays one sheet's stored melody: the 8 notes as the lead line at
  // the canonical tempo, closing with the tutti triad on the last
  // note — the same shape as the canonical arrangement in melody.js.
  function playerPlay(notes) {
    playerStop();
    const ctx = ensureCtx();
    if (!ctx || !notes || !notes.length) return;
    const token = playToken;
    const master = ctx.createGain();
    master.gain.value = 0.6;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.knee.value = 18;
    comp.ratio.value = 4;
    comp.attack.value = 0.003;
    comp.release.value = 0.25;
    master.connect(comp);
    comp.connect(ctx.destination);
    const bag = { sources: [], nodes: [comp] };
    const t0 = ctx.currentTime + 0.05;
    const starts = [];
    let t = 0;
    for (const n of notes) {
      starts.push(t);
      t += n.beats * BEAT_SECONDS;
    }
    const total = t;
    notes.forEach((n, i) => {
      const dur = n.beats * BEAT_SECONDS;
      scheduleVoice(ctx, master, bag, "flute", n.midi, t0 + starts[i], dur, 0.42);
      scheduleVoice(ctx, master, bag, "strings", n.midi, t0 + starts[i], dur, 0.22);
    });
    let root = notes[notes.length - 1].midi - 24;
    while (root > 55) root -= 12;
    while (root < 36) root += 12;
    const triad = [root, root + 4, root + 7];
    for (const m of triad) {
      scheduleVoice(ctx, master, bag, "brass", m, t0 + total + 0.02, 0.8, 0.40);
      scheduleVoice(ctx, master, bag, "strings", m, t0 + total + 0.02, 0.8, 0.30);
    }
    scheduleVoice(ctx, master, bag, "timp", root, t0 + total + 0.02, 0.8, 0.35);
    const timer = setTimeout(() => {
      if (playState && playState.token === token) playState = null;
    }, (total + 0.82) * 1000 + 150);
    playState = { sources: bag.sources, nodes: bag.nodes, master, timer, token };
  }

  window.addEventListener("pagehide", playerStop);
  window.addEventListener("beforeunload", playerStop);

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
    const notes = notesOf(s);
    const el = document.createElement("div");
    el.className = "line";
    const noteNames = notes ? notes.map((n) => n.name).join(" · ") : "";
    el.innerHTML =
      `<div class="line-label"><span class="line-name">${displayName(s)}</span>` +
      `<span class="line-meta">${T("sb_sheet_of", { n: s.id })}</span>` +
      `<button type="button" class="line-play" data-id="${s.id}">${playingId === s.id ? T("sb_stop") : T("sb_play")}</button></div>` +
      `<div class="line-staff">${notes ? staffSvg(notes) : ""}<div class="line-notes">${noteNames}</div></div>`;
    return el;
  }

  function renderBook() {
    book.innerHTML = "";
    const pageEl = document.createElement("div");
    pageEl.className = "book-page";
    const totalPages = Math.max(1, Math.ceil(sheets.length / LINES_PER_PAGE));
    if (page >= totalPages) page = totalPages - 1;
    if (page < 0) page = 0;
    const rows = sheets.slice(page * LINES_PER_PAGE, (page + 1) * LINES_PER_PAGE);
    $("sbPager").hidden = sheets.length === 0;
    $("sbPageInfo").textContent = T("sb_page_of", { a: page + 1, b: totalPages });
    $("sbPrev").disabled = page === 0;
    $("sbNext").disabled = page >= totalPages - 1;
    for (const s of rows) pageEl.appendChild(lineEl(s));
    book.appendChild(pageEl);
    const c = $("sbCount");
    if (c) c.textContent = sheets.length ? T("sb_count", { n: sheets.length }) : "";
    $("sbEmpty").hidden = sheets.length > 0;
  }

  // ---- gallery navigation: jump to a sheet number ----------------------
  function goToSheet() {
    const v = ($("sbJump").value || "").trim().replace(/^#/, "");
    const n = /^\d+$/.test(v) ? parseInt(v, 10) : NaN;
    const idx = sheets.findIndex((s) => s.id === n);
    if (idx < 0) {
      $("sbNotFound").hidden = false;
      return;
    }
    $("sbNotFound").hidden = true;
    page = Math.floor(idx / LINES_PER_PAGE);
    renderBook();
    const btn = document.querySelector('.line-play[data-id="' + n + '"]');
    const line = btn && btn.closest(".line");
    if (line) {
      line.scrollIntoView({ block: "center" });
      if (!one.on) {
        line.classList.add("playing");
        setTimeout(() => line.classList.remove("playing"), 1600);
      }
    }
  }

  // ---- single-line playback ---------------------------------------------
  function refreshPlayButtons() {
    document.querySelectorAll(".line-play").forEach((b) => {
      b.textContent = Number(b.dataset.id) === playingId ? T("sb_stop") : T("sb_play");
    });
  }

  let pollTimer = null;
  function watchPlayback() {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = setInterval(() => {
      if (playingId === null) {
        clearInterval(pollTimer);
        pollTimer = null;
        return;
      }
      if (soundOff()) {
        // the site sound toggle silences the book too
        playerStop();
        playingId = null;
        refreshPlayButtons();
        oneStatus(T("sb_sound_off"));
        clearInterval(pollTimer);
        pollTimer = null;
        return;
      }
      if (!playerIsPlaying()) {
        playingId = null;
        refreshPlayButtons();
        clearInterval(pollTimer);
        pollTimer = null;
      }
    }, 500);
  }

  book.addEventListener("click", (e) => {
    const btn = e.target.closest(".line-play");
    if (!btn) return;
    const id = Number(btn.dataset.id);
    const s = sheets.find((x) => x.id === id);
    if (!s) return;
    if (one.on) stopOneSong(false);
    if (playingId === id) {
      playerStop();
      playingId = null;
      refreshPlayButtons();
      return;
    }
    if (soundOff()) {
      oneStatus(T("sb_sound_off"));
      return;
    }
    const notes = notesOf(s);
    if (!notes || !notes.length) return;
    playingId = id;
    playerPlay(notes);
    refreshPlayButtons();
    watchPlayback();
  });

  // ---- One Song: the whole book as a single piece -------------------
  // Every composer's melody, played back to back from line 1 — the
  // orchestra assembled in full. Sequencing polls the local player's
  // own playing state, so each line lasts exactly as long as its
  // playback (notes + closing chord). The book follows the music:
  // the page turns to the line that is sounding and the line is
  // outlined in gold. Any line Play press takes over (the click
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
    const btn = document.querySelector('.line-play[data-id="' + sheets[one.idx].id + '"]');
    if (btn && btn.closest(".line")) btn.closest(".line").classList.add("playing");
  }
  function stopOneSong(finished) {
    one.on = false;
    if (one.poll) { clearInterval(one.poll); one.poll = null; }
    playerStop();
    playingId = null;
    refreshPlayButtons();
    document.querySelectorAll(".line.playing").forEach((el) => el.classList.remove("playing"));
    oneLabel();
    oneStatus(finished ? T("sb_one_done", { n: sheets.length }) : "");
  }
  function oneStep() {
    if (!one.on) return;
    if (one.idx >= sheets.length) { stopOneSong(true); return; }
    if (soundOff()) {
      stopOneSong(false);
      oneStatus(T("sb_sound_off"));
      return;
    }
    const s = sheets[one.idx];
    const targetPage = Math.floor(one.idx / LINES_PER_PAGE);
    if (targetPage !== page) { page = targetPage; renderBook(); }
    const notes = notesOf(s);
    if (!notes || !notes.length) { one.idx++; oneStep(); return; }
    playingId = s.id;
    playerPlay(notes);
    refreshPlayButtons();
    oneHighlight();
    oneStatus(T("sb_playing", { n: one.idx + 1, total: sheets.length, name: displayName(s) }));
    if (one.poll) clearInterval(one.poll);
    one.poll = setInterval(() => {
      if (!one.on) return;
      if (soundOff()) {
        stopOneSong(false);
        oneStatus(T("sb_sound_off"));
        return;
      }
      if (!playerIsPlaying()) {
        clearInterval(one.poll);
        one.poll = null;
        one.idx++;
        oneStep();
      }
    }, 400);
  }
  function startOneSong() {
    if (!sheets.length) return;
    if (soundOff()) {
      oneStatus(T("sb_sound_off"));
      return;
    }
    $("sbNotFound").hidden = true;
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
    if (page > 0) { page--; $("sbNotFound").hidden = true; renderBook(); book.scrollIntoView({ block: "start" }); }
  });
  $("sbNext").addEventListener("click", () => {
    page++; $("sbNotFound").hidden = true; renderBook(); book.scrollIntoView({ block: "start" });
  });
  $("sbJumpBtn").addEventListener("click", goToSheet);
  $("sbJump").addEventListener("keydown", (e) => {
    if (e.key === "Enter") goToSheet();
  });

  function applyJumpPlaceholder() {
    const inp = $("sbJump");
    if (inp) inp.placeholder = T("sb_jump_ph");
  }
  applyJumpPlaceholder();
  document.addEventListener("symphony-lang-changed", () => {
    applyJumpPlaceholder();
    renderBook();
    refreshPlayButtons();
  });

  fetch("book-data.json", { cache: "no-cache" })
    .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then((data) => {
      sheets = Array.isArray(data.sheets) ? data.sheets : [];
      renderBook();
    })
    .catch(() => {
      $("sbError").hidden = false;
      $("sbEmpty").hidden = true;
    });
})();
