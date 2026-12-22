// melody-card.js — the /melody page: paste any address, see and
// hear its eight notes, share them. Derivation and playback are
// NOT reimplemented here: both come from melody.js
// (window.SymphonyMelody.deriveMelody / playAddress), which holds
// the canonical locked recipe — keccak-256 of the 20 address
// bytes (via the site's ethers), note i = SCALE[b[i] mod 10] on
// [C4 D4 E4 G4 A4 C5 D5 E5 G5 A5], rhythm from b[8+i] (odd =
// 1 beat, even = 0.5 beat, 1 beat = 0.45 s). This file only
// draws the staff, wires the buttons, and builds share links.
// Nothing is stored or sent: the address never leaves the page
// except inside a share link the visitor chooses to post.
(function () {
  const T = (key, vars) => (window.t ? window.t(key, vars) : key);
  const $ = (id) => document.getElementById(id);
  const SALE_URL = "https://symphony-opus.pages.dev/sale";
  const MELODY_URL = "https://symphony-opus.pages.dev/melody";
  // Diatonic staff steps above C4 for the ten scale notes.
  const STEP = { C4: 0, D4: 1, E4: 2, G4: 4, A4: 5, C5: 7, D5: 8, E5: 9, G5: 11, A5: 12 };

  let current = null; // { address, notes }

  function shortAddr(a) {
    return a.slice(0, 6) + "…" + a.slice(-4);
  }

  function drawStaff(notes) {
    const W = 720, H = 210, left = 56, right = 24, top = 34, stepPx = 7;
    // Staff lines at diatonic steps 2,4,6,8,10 (E4 G4 B4 D5 F5).
    const y = (step) => top + (12 - step) * stepPx;
    let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${notes.map((n) => n.name).join(" ")}" style="width:100%;height:auto;display:block">`;
    s += `<text x="10" y="${y(6) + 16}" font-size="52" fill="var(--gold)">𝄞</text>`;
    for (const ls of [2, 4, 6, 8, 10]) {
      s += `<line x1="${left}" y1="${y(ls)}" x2="${W - right}" y2="${y(ls)}" stroke="var(--line)" stroke-width="1.4"/>`;
    }
    const slot = (W - left - right) / 8;
    notes.forEach((n, i) => {
      const cx = left + slot * (i + 0.5);
      const cy = y(STEP[n.name]);
      const hollow = n.beats === 1; // 1 beat = half note, 0.5 = quarter
      // Ledger lines for notes outside the staff (C4 below, A5 above).
      for (const ls of [0, 12]) {
        if (STEP[n.name] === ls) {
          s += `<line x1="${cx - 15}" y1="${y(ls)}" x2="${cx + 15}" y2="${y(ls)}" stroke="var(--line)" stroke-width="1.4"/>`;
        }
      }
      const stemUp = STEP[n.name] < 6;
      const sx = stemUp ? cx + 10 : cx - 10;
      const sy2 = stemUp ? cy - 42 : cy + 42;
      s += `<line x1="${sx}" y1="${cy}" x2="${sx}" y2="${sy2}" stroke="var(--gold2)" stroke-width="2"/>`;
      s += `<ellipse cx="${cx}" cy="${cy}" rx="11" ry="7.5" transform="rotate(-16 ${cx} ${cy})" fill="${hollow ? "var(--bg2)" : "var(--gold)"}" stroke="var(--gold)" stroke-width="2"/>`;
      s += `<text x="${cx}" y="${H - 34}" text-anchor="middle" font-size="15" fill="var(--gold2)">${n.name}</text>`;
      s += `<text x="${cx}" y="${H - 14}" text-anchor="middle" font-size="12" fill="var(--muted)">${n.beats}♪</text>`;
    });
    s += "</svg>";
    return s;
  }

  function render() {
    const box = $("melcResult");
    if (!current) { box.hidden = true; return; }
    box.hidden = false;
    $("melcYours").textContent = T("melc_yours", { addr: shortAddr(current.address) });
    $("melcStaff").innerHTML = drawStaff(current.notes);
    $("melcNotes").textContent = current.notes
      .map((n) => `${n.name} (${n.beats})`).join(" · ");
    const notesText = current.notes.map((n) => n.name).join(" ");
    const share = T("melc_share_text", { notes: notesText });
    $("melcShareX").href = "https://twitter.com/intent/tweet?text=" +
      encodeURIComponent(share) + "&url=" + encodeURIComponent(SALE_URL);
    $("melcPlayBtn").textContent = T("melc_play");
  }

  function show() {
    const raw = ($("melcAddr").value || "").trim();
    const status = $("melcStatus");
    if (!/^0x[0-9a-fA-F]{40}$/.test(raw) ||
        !window.SymphonyMelody || typeof ethers === "undefined") {
      current = null;
      render();
      status.textContent = T("melc_invalid");
      return;
    }
    const address = ethers.getAddress(raw);
    const notes = window.SymphonyMelody.deriveMelody(address);
    if (!notes) {
      current = null;
      render();
      status.textContent = T("melc_invalid");
      return;
    }
    status.textContent = "";
    current = { address, notes };
    render();
  }

  $("melcShowBtn").addEventListener("click", show);
  $("melcAddr").addEventListener("keydown", (e) => {
    if (e.key === "Enter") show();
  });
  $("melcPlayBtn").addEventListener("click", () => {
    if (!current) return;
    // playAddress toggles: a second click stops the phrase.
    window.SymphonyMelody.playAddress(current.address);
    const btn = $("melcPlayBtn");
    btn.textContent = T("mel_stop");
    const iv = setInterval(() => {
      if (!window.SymphonyMelody.isPlaying()) {
        btn.textContent = T("melc_play");
        clearInterval(iv);
      }
    }, 300);
  });
  $("melcCopyBtn").addEventListener("click", async () => {
    const link = current ? MELODY_URL + "?a=" + current.address : MELODY_URL;
    try {
      await navigator.clipboard.writeText(link);
      $("melcCopyStatus").textContent = T("melc_copied") + " " + link;
    } catch (e) {
      $("melcCopyStatus").textContent = link;
    }
  });
  document.addEventListener("symphony-lang-changed", render);

  // Arriving through a shared ?a= link shows that melody at once.
  const pre = new URLSearchParams(location.search).get("a");
  if (pre) {
    $("melcAddr").value = pre;
    show();
  }
})();
