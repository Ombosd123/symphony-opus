// Maestros roster — OPUS MAGNUM holders, names only (no wallet addresses,
// the same rule as the Songbook). Data: maestros-data.json, appended by the
// hourly Magnum watch from BadgeMinted events and rendered here as-is.
// Paged like the Songbook, 10 holders per page, so the roster never grows
// into an endless list. The section stays hidden until a holder exists.
(function () {
  var box = document.getElementById("maestros");
  var list = document.getElementById("maestroList");
  if (!box || !list) return;
  var PER_PAGE = 10;
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
                "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function fmtDate(iso) {
    var p = String(iso || "").split("-");
    if (p.length !== 3) return String(iso || "");
    return Number(p[2]) + " " + (MONTHS[Number(p[1]) - 1] || "") + " " + p[0];
  }
  function pageOf(a, b) {
    if (typeof window.T === "function") return window.T("sb_page_of", { a: a, b: b });
    return "Page " + a + " of " + b;
  }
  fetch("maestros-data.json", { cache: "no-cache" })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (data) {
      var holders = (data && data.holders) || [];
      if (!holders.length) return;
      var pager = document.getElementById("maestroPager");
      var info = document.getElementById("maestroPageInfo");
      var prev = document.getElementById("maestroPrev");
      var next = document.getElementById("maestroNext");
      var page = 0;
      function render() {
        var totalPages = Math.max(1, Math.ceil(holders.length / PER_PAGE));
        if (page >= totalPages) page = totalPages - 1;
        var rows = holders.slice(page * PER_PAGE, (page + 1) * PER_PAGE);
        list.innerHTML = rows.map(function (h) {
          var meta = h.pass > 0
            ? "Prelude Pass No. " + h.pass + " · Songbook sheet " + h.pass + " · " + fmtDate(h.date)
            : fmtDate(h.date);
          return '<li class="maestro-row">' +
            '<span class="maestro-name">' + h.name + "</span>" +
            '<span class="maestro-meta">' + meta + "</span>" +
            '<a class="maestro-link" href="songbook.html">Songbook →</a>' +
            "</li>";
        }).join("");
        if (pager && info && prev && next) {
          pager.hidden = totalPages <= 1;
          info.textContent = pageOf(page + 1, totalPages);
          prev.disabled = page === 0;
          next.disabled = page >= totalPages - 1;
        }
      }
      if (prev) prev.addEventListener("click", function () { if (page > 0) { page--; render(); } });
      if (next) next.addEventListener("click", function () { page++; render(); });
      // Passless count (20 Dec 2026, link-blade question): aggregate only,
      // computed from the same roster data as the list — no names, no ids.
      var passlessEl = document.getElementById("maestroPassless");
      function renderPassless() {
        if (!passlessEl) return;
        var n = holders.filter(function (h) { return !(h.pass > 0); }).length;
        passlessEl.textContent = (typeof window.t === "function")
          ? window.t("sc_maestros_passless", { n: n, total: holders.length })
          : n + " of " + holders.length + " Maestros completed the streak without a Prelude Pass. The list stays single and undifferentiated — this count is the only marker, and it names no one.";
      }
      renderPassless();
      document.addEventListener("symphony-lang-changed", renderPassless);
      render();
      box.hidden = false;
      // Stale notice (19 Dec 2026, Cinnabar threshold): no auto-refresh —
      // the figure never changes itself under a reader. When the tab
      // regains focus and the roster has moved since it was read, say so
      // and leave the reload to the reader.
      var readStamp = data && data.updated;
      var notice = null;
      function checkMoved() {
        if (document.visibilityState !== "visible" || notice) return;
        fetch("maestros-data.json", { cache: "no-cache" })
          .then(function (r) { return r.ok ? r.json() : null; })
          .then(function (d) {
            if (!d || notice) return;
            var moved = (d.updated && readStamp && d.updated !== readStamp) ||
              ((d.holders || []).length !== holders.length);
            if (!moved) return;
            notice = document.createElement("p");
            notice.className = "small muted";
            notice.textContent = (typeof window.T === "function" && window.T("mk_roster_moved")) ||
              "The roster has moved since you read this — reload to update.";
            box.insertBefore(notice, box.firstChild);
          })
          .catch(function () {});
      }
      document.addEventListener("visibilitychange", checkMoved);
      window.addEventListener("focus", checkMoved);
    })
    .catch(function () {});
})();
