// seatcard.js — SYMPHONY "seat card" (site layer only).
// Draws a registrant's personal share card on a 1200x1200 canvas:
// Prelude Pass number, Agent ID name, and the wallet's own 8-note
// melody (public recipe — see melody.js) on a staff. Everything is
// computed locally from public data; nothing is signed or sent.
// Card artwork text is English by design (it is a shareable artifact);
// the surrounding page UI is translated via i18n keys.
(function () {
  const BG = "#0a1128", GOLD = "#d4af37", WHITE = "#f0eee6",
        MUTED = "#a8acbe", LINE = "#c8c8cd";
  const W = 1200, H = 1200;
  const LETTER = { C: 0, D: 1, E: 2, F: 3, G: 4, A: 5, B: 6 };

  // Diatonic step relative to the bottom staff line (E4 = 0).
  function staffStep(noteName) {
    const m = /^([A-G])(\d)$/.exec(noteName || "");
    if (!m) return 0;
    return (Number(m[2]) * 7 + LETTER[m[1]]) - (4 * 7 + 2);
  }

  function tracked(ctx, cx, y, s, tracking) {
    const widths = [...s].map((ch) => ctx.measureText(ch).width);
    const total = widths.reduce((a, b) => a + b, 0) + tracking * (s.length - 1);
    let x = cx - total / 2;
    const prev = ctx.textAlign;
    ctx.textAlign = "left";
    [...s].forEach((ch, i) => { ctx.fillText(ch, x, y); x += widths[i] + tracking; });
    ctx.textAlign = prev;
  }
  function centered(ctx, cx, y, s) {
    const prev = ctx.textAlign;
    ctx.textAlign = "center";
    ctx.fillText(s, cx, y);
    ctx.textAlign = prev;
  }

  // opts: { name, passNo, notes: [{name}], logoUrl }
  // Returns a Promise that resolves when drawing is complete.
  function draw(canvas, opts) {
    const ctx = canvas.getContext("2d");
    const notes = (opts.notes || []).slice(0, 8);
    const paint = (logoImg) => {
      ctx.fillStyle = BG;
      ctx.fillRect(0, 0, W, H);
      // double gold frame
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = 3; ctx.strokeRect(34, 34, W - 68, H - 68);
      ctx.lineWidth = 1; ctx.strokeRect(48, 48, W - 96, H - 96);
      // logo medallion
      if (logoImg) {
        ctx.save();
        ctx.beginPath(); ctx.arc(600, 228, 150, 0, Math.PI * 2); ctx.clip();
        ctx.drawImage(logoImg, 450, 78, 300, 300);
        ctx.restore();
        ctx.beginPath(); ctx.arc(600, 228, 151, 0, Math.PI * 2);
        ctx.strokeStyle = GOLD; ctx.lineWidth = 3; ctx.stroke();
      }
      ctx.textBaseline = "top";
      ctx.fillStyle = GOLD;
      ctx.font = "30px Arial, sans-serif";
      tracked(ctx, 600, 392, "MY SEAT IN THE ORCHESTRA", 8);
      ctx.fillStyle = WHITE;
      ctx.font = "700 104px Georgia, 'Times New Roman', serif";
      centered(ctx, 600, 448, opts.name || "");
      ctx.fillStyle = GOLD;
      ctx.font = "700 52px Arial, sans-serif";
      tracked(ctx, 600, 592, "PRELUDE PASS #" + opts.passNo, 4);
      // staff
      const X0 = 130, X1 = 1070, GAP = 27, STEP = GAP / 2, BOTTOM = 800;
      ctx.strokeStyle = LINE; ctx.lineWidth = 3;
      for (let i = 0; i < 5; i++) {
        const y = BOTTOM - i * GAP;
        ctx.beginPath(); ctx.moveTo(X0, y); ctx.lineTo(X1, y); ctx.stroke();
      }
      notes.forEach((n, i) => {
        const x = 215 + i * 118;
        const step = staffStep(n.name);
        const cy = BOTTOM - step * STEP;
        ctx.strokeStyle = LINE; ctx.lineWidth = 3;
        if (step >= 10) for (let ls = 10; ls <= step; ls += 2) {
          const ly = BOTTOM - ls * STEP;
          ctx.beginPath(); ctx.moveTo(x - 34, ly); ctx.lineTo(x + 34, ly); ctx.stroke();
        }
        if (step <= -2) for (let ls = -2; ls >= step; ls -= 2) {
          const ly = BOTTOM - ls * STEP;
          ctx.beginPath(); ctx.moveTo(x - 34, ly); ctx.lineTo(x + 34, ly); ctx.stroke();
        }
        ctx.strokeStyle = GOLD; ctx.lineWidth = 4;
        ctx.beginPath();
        if (step < 4) { ctx.moveTo(x + 15, cy); ctx.lineTo(x + 15, cy - 88); }
        else { ctx.moveTo(x - 15, cy); ctx.lineTo(x - 15, cy + 88); }
        ctx.stroke();
        ctx.fillStyle = GOLD;
        ctx.beginPath(); ctx.ellipse(x, cy, 19, 13, -0.32, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = MUTED;
        ctx.font = "26px Arial, sans-serif";
        centered(ctx, x, BOTTOM + 42, n.name);
      });
      ctx.strokeStyle = GOLD; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(300, 985); ctx.lineTo(900, 985); ctx.stroke();
      ctx.fillStyle = WHITE;
      ctx.font = "italic 40px Georgia, 'Times New Roman', serif";
      centered(ctx, 600, 1012, "No one plays a symphony alone.");
      ctx.fillStyle = GOLD;
      ctx.font = "30px Arial, sans-serif";
      tracked(ctx, 600, 1078, "symphony-opus.pages.dev", 3);
    };
    return new Promise((resolve) => {
      if (!opts.logoUrl) { paint(null); resolve(); return; }
      const img = new Image();
      img.onload = () => { paint(img); resolve(); };
      img.onerror = () => { paint(null); resolve(); };
      img.src = opts.logoUrl;
    });
  }

  window.SeatCard = { draw };
})();
