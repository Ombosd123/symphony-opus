// wall.js — the Buyers' Wall (/wall): who has already taken a
// seat, read live from the contracts. Privacy boundary, absolute:
// this page renders aggregate counts and ordinal seat holders
// only — never an address, name, or handle. Owner addresses are
// read in the visitor's browser to count wallets and Prelude
// overlap, and are never displayed or sent anywhere.
//
// Reads (own minimal ABIs here; sale.js SALE_ABI is untouched):
//   SymphonySale.totalSold(), SymphonyPass.ownerOf(1..totalSold),
//   PreludeRegistry.passOf(wallet) per unique holder.
// All reads go through window.SymphonyRead (config.js failover
// pool). The static snapshot baked into wall.html (block
// 140,840,887, 22 Dec 2026) stays visible for text-only readers
// and until the live read lands; if every endpoint fails, the
// snapshot stands and the page says so.
(function () {
  const CFG = window.SYMPHONY_CONFIG || {};
  const T = (key, vars) => (window.t ? window.t(key, vars) : key);
  const $ = (id) => document.getElementById(id);
  const SALE_ABI = ["function totalSold() view returns (uint256)"];
  const PASS_ABI = ["function ownerOf(uint256) view returns (address)"];
  const PRELUDE_ABI = ["function passOf(address) view returns (uint256)"];
  const TOTAL = 5000;

  let live = null; // { sold, wallets, prelude, counts[], block }

  function fmt(n) {
    return Number(n).toLocaleString("en-US");
  }

  function render() {
    if (!live) return;
    $("wallLive").textContent = T("wall_live", {
      sold: fmt(live.sold), wallets: fmt(live.wallets), block: fmt(live.block),
    });
    $("wallBar").style.width = ((live.sold / TOTAL) * 100).toFixed(2) + "%";
    $("wallSeats").innerHTML = live.counts.map((n, i) =>
      `<div class="wall-seat"><span class="wall-seat-no">${T("wall_holder", { n: i + 1 })}</span>` +
      `<span class="wall-seat-n">${T(n === 1 ? "wall_passes" : "wall_passes_plural", { n })}</span></div>`
    ).join("");
    $("wallHonest").textContent = live.prelude === live.wallets
      ? T("wall_honest", { wallets: fmt(live.wallets) })
      : T("wall_honest_some", { wallets: fmt(live.wallets), prelude: fmt(live.prelude) });
  }

  async function readAll(rpc) {
    const sale = new ethers.Contract(CFG.SALE_ADDRESS, SALE_ABI, rpc);
    const pass = new ethers.Contract(CFG.PASS_ADDRESS, PASS_ABI, rpc);
    const prelude = new ethers.Contract(CFG.PRELUDE_ADDRESS, PRELUDE_ABI, rpc);
    const [soldRaw, block] = await Promise.all([sale.totalSold(), rpc.getBlockNumber()]);
    const sold = Number(soldRaw);
    const owners = [];
    const CHUNK = 60;
    for (let start = 1; start <= sold; start += CHUNK) {
      const ids = [];
      for (let id = start; id < Math.min(start + CHUNK, sold + 1); id++) ids.push(id);
      const batch = await Promise.all(ids.map((id) => pass.ownerOf(id)));
      owners.push(...batch);
    }
    const perWallet = new Map();
    for (const o of owners) {
      const k = o.toLowerCase();
      perWallet.set(k, (perWallet.get(k) || 0) + 1);
    }
    const wallets = [...perWallet.keys()];
    let preludeCount = 0;
    for (let start = 0; start < wallets.length; start += CHUNK) {
      const slice = wallets.slice(start, start + CHUNK);
      const flags = await Promise.all(slice.map((w) => prelude.passOf(w)));
      preludeCount += flags.filter((v) => Number(v) > 0).length;
    }
    live = {
      sold,
      wallets: wallets.length,
      prelude: preludeCount,
      counts: [...perWallet.values()].sort((a, b) => b - a),
      block,
    };
  }

  document.addEventListener("symphony-lang-changed", render);

  if (typeof ethers !== "undefined" && window.SymphonyRead) {
    window.SymphonyRead.attempt(readAll).then((ok) => {
      if (ok && live) render();
      else $("wallLive").textContent = T("wall_snapshot") + " " + T("wall_error");
    });
  }
})();
