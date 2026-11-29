// header.js — shared header widgets: slide-in menu drawer,
// notifications bell, profile avatar button.
//
// The top bar stays slim (logo, language, sound, bell, avatar,
// burger); the full menu lives in the drawer, grouped like the
// sections of a score. Notifications combine two honest feeds:
// curated project updates (updates.json, maintained at milestones)
// and the newest on-chain registrations (book-data.json). The bell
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
      ["profile.html", "nav_profile"], ["index.html#prelude", "nav_prelude"],
      ["index.html#soundcheck", "nav_soundcheck"], ["index.html#presale", "nav_presale"],
      ["index.html#sale", "nav_sale"], ["index.html#market", "nav_market"]] },
    { title: "hdr_community", items: [
      ["leaderboard.html", "nav_leaderboard"], ["songbook.html", "nav_songbook"]] },
    { title: "hdr_project", items: [
      ["partner.html", "nav_partner"], ["roadmap.html", "nav_roadmap"], ["scherzo.html", "nav_scherzo"],
      ["faq.html", "nav_faq"], ["index.html#contact", "nav_contact"], ["verify.html", "nav_verify"]] },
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
    const p = location.pathname.split("/").pop();
    return p === "" ? "index.html" : p;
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
        const isActive = frag
          ? file === here && "#" + frag === hash
          : file === here && !hash;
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
