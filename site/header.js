// header.js — shared header widgets: slide-in menu drawer,
// notifications bell, profile avatar button.
//
// The top bar stays slim (logo, language, sound, bell, avatar,
// burger); the full menu lives in the drawer, grouped like the
// sections of a score. Notifications combine two honest feeds:
// curated project updates (updates.json, maintained at milestones)
// and the newest on-chain registrations, read live from the
// contracts when the panel opens (book-data.json is the fallback
// snapshot). The bell
// dot lights when a project update is newer than the last one this
// browser has seen; opening the panel marks them seen.
//
// Avatar: links to the profile page. When the page's own wallet
// code reports a connected account it can call
// window.SymphonyHeader.setAccount(address, name) and the button
// turns into a gold initial chip. A "?hdr=connected" URL parameter
// simulates that state for design previews only.
(function () {
  const T = (key, vars) => (window.t ? window.t(key, vars) : key);
  const $ = (id) => document.getElementById(id);
  const burger = $("hdrBurger");
  if (!burger) return;

  const GROUPS = [
    { title: "hdr_main", items: [
      ["index.html", "nav_home"], ["profile.html", "nav_profile"], ["prelude.html", "nav_prelude"],
      ["seat.html", "nav_seat"], ["soundcheck.html", "nav_soundcheck"], ["presale.html", "nav_presale"],
      ["sale.html", "nav_sale"], ["market.html", "nav_market"], ["verdict.html", "nav_verdict"]] },
    { title: "hdr_community", items: [
      ["leaderboard.html", "nav_leaderboard"], ["songbook.html", "nav_songbook"],
      ["melody.html", "nav_melody"], ["wall.html", "nav_wall"]] },
    { title: "hdr_project", items: [
      ["partner.html", "nav_partner"], ["roadmap.html", "nav_roadmap"], ["scherzo.html", "nav_scherzo"],
      ["faq.html", "nav_faq"], ["contact.html", "nav_contact"], ["verify.html", "nav_verify"],
      ["proof.html", "nav_proof"]] },
  ];

  // ---------- drawer ----------
  const backdrop = document.createElement("div");
  backdrop.className = "hdr-backdrop";
  backdrop.hidden = true;
  const drawer = document.createElement("aside");
  drawer.className = "hdr-drawer";
  drawer.setAttribute("aria-hidden", "true");
  document.body.appendChild(backdrop);
  document.body.appendChild(drawer);

  function currentFile() {
    // Cloudflare Pages serves clean URLs (/prelude, not
    // /prelude.html), so compare extension-free on both sides —
    // otherwise only the home item ever matches and lights gold.
    const p = location.pathname.split("/").pop();
    return (p === "" ? "index.html" : p).replace(/\.html$/, "");
  }

  function renderDrawer() {
    const here = currentFile();
    const hash = location.hash || "";
    let html = `<div class="d-head"><span class="d-logo">SYMPHONY</span>` +
      `<button type="button" class="hdr-iconbtn" id="hdrDrawerClose" aria-label="Close">✕</button></div>`;
    for (const g of GROUPS) {
      html += `<h4>${T(g.title)}</h4>`;
      for (const [href, key] of g.items) {
        // Exactly one item may be highlighted (Awa, 2026-11-30): all
        // menu text is white; only the nav that is actually open is
        // gold. A section link counts as open only when the URL hash
        // names it — matching the bare file would light up all six
        // index sections at once on the home page.
        const [file, frag] = href.split("#");
        const fileNorm = file.replace(/\.html$/, "");
        const isActive = frag
          ? fileNorm === here && "#" + frag === hash
          : fileNorm === here && !hash;
        const active = isActive ? ' class="d-item active"' : ' class="d-item"';
        html += `<a href="${href}"${active}>${T(key)}</a>`;
      }
    }
    drawer.innerHTML = html;
    const close = $("hdrDrawerClose");
    if (close) close.addEventListener("click", closeDrawer);
  }

  function openDrawer() {
    renderDrawer();
    backdrop.hidden = false;
    drawer.classList.add("open");
    drawer.setAttribute("aria-hidden", "false");
    closePanel();
  }
  function closeDrawer() {
    backdrop.hidden = true;
    drawer.classList.remove("open");
    drawer.setAttribute("aria-hidden", "true");
  }
  burger.addEventListener("click", openDrawer);
  backdrop.addEventListener("click", closeDrawer);

  // ---------- notifications ----------
  const bellBtn = $("ntBellBtn");
  const panel = $("ntPanel");
  const dot = $("ntDot");
  let updates = [];
  let activity = [];
  let badgeLines = [];
  let buyLines = [];

  function langText(item) {
    const lang = window.symphonyLang || "en";
    return item[lang] || item.en || "";
  }

  function seenDate() {
    try { return localStorage.getItem("symphony-notif-seen") || ""; } catch (e) { return ""; }
  }

  function hasUnread() {
    const seen = seenDate();
    return updates.some((u) => u.date > seen);
  }

  function renderPanel() {
    if (!panel) return;
    const seen = seenDate();
    let html = `<div class="nt-head"><h3>${T("nt_title")}</h3>` +
      `<button type="button" id="ntMarkAll" class="nt-markall"${hasUnread() ? "" : " disabled"}>${T("nt_mark_all")}</button></div><ul>`;
    if (!updates.length) html += `<li>${T("nt_empty")}</li>`;
    for (const u of updates) {
      const unreadDot = u.date > seen ? '<span class="nt-unread-dot"></span>' : "";
      html += `<li>${unreadDot}${langText(u)}<span class="nt-date">${u.date}</span></li>`;
    }
    html += `</ul><h4>${T("nt_activity")}</h4><ul>`;
    if (!activity.length) html += `<li>${T("nt_empty")}</li>`;
    for (const a of activity) html += `<li>${a}</li>`;
    html += "</ul>";
    if (badgeLines.length) {
      html += `<h4>${T("nt_badges")}</h4><ul>`;
      for (const a of badgeLines) html += `<li>${a}</li>`;
      html += "</ul>";
    }
    if (buyLines.length) {
      html += `<h4>${T("nt_buys")}</h4><ul>`;
      for (const a of buyLines) html += `<li>${a}</li>`;
      html += "</ul>";
    }
    panel.innerHTML = html;
    const markBtn = $("ntMarkAll");
    if (markBtn) markBtn.addEventListener("click", () => { markSeen(); renderPanel(); });
  }

  function refreshDot() {
    if (!dot) return;
    dot.hidden = !hasUnread();
  }

  function markSeen() {
    if (!updates.length) return;
    const max = updates.map((u) => u.date).sort().pop();
    try { localStorage.setItem("symphony-notif-seen", max); } catch (e) {}
    refreshDot();
  }

  function closePanel() { if (panel) panel.hidden = true; }
  function togglePanel() {
    if (!panel) return;
    if (panel.hidden) {
      renderPanel();
      panel.hidden = false;
      closeDrawer();
      loadLiveActivity();
    } else {
      panel.hidden = true;
    }
  }
  if (bellBtn) bellBtn.addEventListener("click", (e) => { e.stopPropagation(); togglePanel(); });
  document.addEventListener("click", (e) => {
    if (panel && !panel.hidden && !panel.contains(e.target)) closePanel();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { closePanel(); closeDrawer(); }
  });

  fetch("updates.json", { cache: "no-cache" })
    .then((r) => (r.ok ? r.json() : []))
    .then((list) => { updates = Array.isArray(list) ? list : []; refreshDot(); })
    .catch(() => { updates = []; });
  fetch("book-data.json", { cache: "no-cache" })
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      if (!data || !Array.isArray(data.sheets)) return;
      activity = data.sheets.slice(-3).reverse().map((sh) => {
        const name = sh.name ? (sh.name.includes(".") ? sh.name : sh.name + ".ai") : sh.addr.slice(0, 6) + "…" + sh.addr.slice(-4);
        return T("nt_registered", { name, n: sh.id });
      });
    })
    .catch(() => {});

  // Badge mints and (after the phase-2 deploy) buys, from the
  // activity-data.json snapshot rebuilt every four hours by the
  // same job that rebuilds the score chart: these feeds need
  // event scans, which browsers cannot do reliably — the panel
  // never pretends they are live. Only buyers are ever listed,
  // never sellers; each group shows at most three entries.
  const BADGE_NAMES = ["", "FIRST NOTE", "TUNING", "REHEARSAL", "FULL SCORE", "OPUS MAGNUM"];
  fetch("activity-data.json", { cache: "no-cache" })
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      if (!data) return;
      const disp = (x) => (x.name
        ? (x.name.includes(".") ? x.name : x.name + ".ai")
        : "—");
      if (Array.isArray(data.badges)) {
        badgeLines = data.badges.slice(0, 3).map((x) =>
          T("nt_badge", { name: disp(x), badge: BADGE_NAMES[x.badge] || "" }));
      }
      if (Array.isArray(data.buys)) {
        buyLines = data.buys.slice(0, 3).map((x) => {
          if (x.kind === "sale") return T("nt_buy_sale", { name: disp(x), n: x.n || 1 });
          if (x.kind === "presale") return T("nt_buy_presale", { name: disp(x) });
          return T("nt_buy_market", { name: disp(x) });
        });
      }
    })
    .catch(() => {});

  // Live activity: the three newest registrations read straight
  // from the contracts when the panel opens — the same reads the
  // Prelude counter makes, so the panel is never staler than the
  // moment it is opened. The book-data.json snapshot above stays
  // as the fallback when a read fails. Raw JSON-RPC, no ethers:
  // header.js also runs on pages that do not load it.
  const HDR_CFG = window.SYMPHONY_CONFIG || {};
  async function ethCall(to, data) {
    // Endpoint rotation lives in config.js (window.SymphonyRead),
    // so the panel survives any single RPC endpoint failing; the
    // direct single-endpoint fetch below stays only as a fallback
    // in case the helper itself is unavailable.
    if (window.SymphonyRead && window.SymphonyRead.rawCall) {
      return window.SymphonyRead.rawCall(to, data);
    }
    const res = await fetch(HDR_CFG.READ_RPC, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to, data }, "latest"] }),
    });
    if (!res.ok) throw new Error("rpc " + res.status);
    const j = await res.json();
    if (!j || !j.result || j.result === "0x") throw new Error("rpc empty");
    return j.result;
  }
  const wordAt = (hex, i) => hex.slice(2 + i * 64, 2 + (i + 1) * 64);
  function decodeString(hex) {
    const len = parseInt(wordAt(hex, 1), 16);
    const bytes = [];
    for (let i = 0; i < len; i++) bytes.push(parseInt(hex.slice(130 + i * 2, 132 + i * 2), 16));
    return new TextDecoder().decode(new Uint8Array(bytes));
  }
  async function loadLiveActivity() {
    if (!HDR_CFG.READ_RPC || !HDR_CFG.PRELUDE_ADDRESS || !HDR_CFG.AGENT_ID_REGISTRY) return;
    try {
      const n = parseInt(await ethCall(HDR_CFG.PRELUDE_ADDRESS, "0x06661abd"), 16);
      if (!n) return;
      const ids = [n, n - 1, n - 2].filter((x) => x >= 1);
      const lines = await Promise.all(ids.map(async (id) => {
        const ownerHex = await ethCall(HDR_CFG.PRELUDE_ADDRESS, "0x6352211e" + id.toString(16).padStart(64, "0"));
        const owner = "0x" + ownerHex.slice(-40);
        let name = "";
        try { name = decodeString(await ethCall(HDR_CFG.AGENT_ID_REGISTRY, "0xc50a1514" + owner.slice(2).padStart(64, "0"))); } catch (e) { /* the name is a bonus */ }
        const label = name ? (name.includes(".") ? name : name + ".ai") : owner.slice(0, 6) + "…" + owner.slice(-4);
        return T("nt_registered", { name: label, n: id });
      }));
      if (lines.length) {
        activity = lines;
        if (panel && !panel.hidden) renderPanel();
      }
    } catch (e) { /* the snapshot stays */ }
  }

  // ---------- avatar ----------
  const avatar = $("hdrAvatar");
  function setAccount(address, name) {
    if (!avatar) return;
    if (address) {
      avatar.classList.add("connected");
      avatar.textContent = (name || address).replace(/\.ai$/, "").charAt(0).toUpperCase() || "S";
      avatar.title = name || address;
    } else {
      avatar.classList.remove("connected");
      avatar.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="8" r="3.6"/><path d="M4.5 20c.8-3.6 3.8-5.4 7.5-5.4s6.7 1.8 7.5 5.4"/></svg>';
      avatar.title = "";
    }
  }
  window.SymphonyHeader = { setAccount };
  if (new URLSearchParams(location.search).get("hdr") === "connected") {
    setAccount("0x7c2F6872De3678530D34fca7dEBbEFfc9dA73475", "harno65.ai"); // design preview only
  } else {
    setAccount(null);
  }

  document.addEventListener("symphony-lang-changed", () => {
    renderDrawer();
    if (panel && !panel.hidden) renderPanel();
  });
})();
