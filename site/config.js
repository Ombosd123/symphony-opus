// config.js — SYMPHONY site configuration.
//
// ============================================================
//  PHASE 1 — NOT DEPLOYED YET.
//  Fill the three contract addresses below AFTER the Remix
//  deployment (see ../REMIX-DEPLOY-KIT.md), then redeploy the
//  site. Until then the site runs in info-only mode: counters
//  show "—" and wallet actions stay disabled.
// ============================================================
window.SYMPHONY_CONFIG = {
  // --- Contract addresses (BNB Chain mainnet) — TO FILL AFTER DEPLOY ---
  PRELUDE_ADDRESS: "0xeA2FC84d8B87cB8CbCd27bda65761625BB7dB678", // PreludeRegistry
  SOUNDCHECK_ADDRESS: "0xf29BB5C9266e4bD829be23cC9878e241fb85DD71", // Soundcheck
  VAULT_ADDRESS: "0x4d32E4a76C7389445F9CB76f7098E4D50E0503A7", // TreasuryVault

  // --- Phase 2 (deploy 6 Dec 2026) — FILL AFTER DEPLOY ---
  // While any of these is empty the market section stays in its
  // closed state, exactly as published today. The market UI also
  // opens only when the market contract itself reports open
  // (sale sold out AND before the verdict — SPEC §23), so filling
  // the addresses alone never opens it early.
  SALE_ADDRESS: "0x92C0e554590940693819e2D9F4ecA1EbC9DdF7fF", // SymphonySale
  PASS_ADDRESS: "0xD3222179b1E05F98A5964bebaB2f381DF1E3c085", // SymphonyPass
  MARKET_ADDRESS: "0x17b8A2D49B11A7E7e2130C24e7A12725cb3Dd4E1", // SymphonyMarket
  MARKET_DEPLOY_BLOCK: 137762252, // SymphonyMarket deployment block — the Listed-event scan starts here
  SALE_DEPLOY_BLOCK: 137761308, // SymphonySale deployment block — the passport's PassBought/PassMinted scans start here (fill after deploy)
  PRELUDE_DEPLOY_BLOCK: 135078488, // PreludeRegistry deployment block — the Registered-event scan starts here
  SOUNDCHECK_DEPLOY_BLOCK: 135078923, // Soundcheck deployment block — the BadgeMinted-event scan starts here
  VERS_ADDRESS: "0x1BFf1AcaFFdaFFb713Eb72b857180C326f595cc9", // VersToken
  REST_ADDRESS: "0xC33850Ddf7606C21c20e90531e39D56939d82077", // RestToken
  PRESALE_ADDRESS: "0x15B96Ae4663Be95d841aC1096CC402B36dCbc3E5", // OpusPresale
  VAULT2_ADDRESS: "0x0688D30F710D9870C7Bc62e2Bc3745393f6cC2C3", // TreasuryVault (phase 2)
  OPUS_ADDRESS: "0x14d958bdFd27eCbA02eBF6742F5D1B8CF04431aF", // OpusToken
  KEY_ADDRESS: "0xb8ce7E8C2D2b159e927AF93720e1C4d2196a2434", // ScherzoKey
  DISTRIBUTOR_ADDRESS: "0x7c4203A5dF380663A177681D01C8BD31FFEfa894", // OpusDistributor
  VESTING_ADDRESS: "0xf4aCc507EBa4cfE19e67De27b5C07b2a8865e340", // TeamVesting
  SEAT_ADDRESS: "0x05e601813D4F3d1Cb384b1c4E3489205F4C214C2", // PublicSeat (deploy 15 Dec 2026)

  // --- Fixed network / ecosystem values ---
  AGENT_ID_REGISTRY: "0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F",
  USDT_ADDRESS: "0x55d398326f99059fF775485246999027B3197955", // BSC USDT (18 decimals)
  TREASURY_WALLET: "0x06509A5D9496A3Bfc996495c53AAA57515ca569e",
  CHAIN_ID: 56,
  CHAIN_NAME: "BNB Smart Chain",
  READ_RPC: "https://bsc-rpc.publicnode.com",
  // Read pool for plain contract views, in failover order —
  // consumed by window.SymphonyRead at the bottom of this file.
  // The counter failure of 29 Nov 2026 was a single-endpoint
  // failure: READ_RPC alone hiccuped and there was nothing behind
  // it, so the counters silently sat at "—". Since 5 Dec 2026
  // publicnode heads the pool and READ_RPC points at it:
  // Indonesian mobile carriers throttle *.binance.org, so a call
  // to bsc-dataseed HANGS there instead of failing fast, and with
  // dataseed first the rotation reached a working endpoint only
  // after a long stall — the counters sat at "—" on mobile data
  // while loading instantly on WiFi. Dataseed stays in the pool
  // as second in line. Every READ_RPC consumer on the site uses
  // it for reads only (wallet writes go through the injected
  // provider), so repointing it is safe.
  READ_RPCS: [
    "https://bsc-rpc.publicnode.com",
    "https://bsc-dataseed.binance.org",
    "https://bsc.48.club",
    "https://bsc-mainnet.public.blastapi.io",
  ],
  // Endpoints that can actually serve eth_getLogs — bsc-dataseed
  // refuses it at every range, single block included (verified
  // 29 Nov 2026). The market page scans event
  // logs ONLY through these, in order; each entry carries the
  // largest block span that endpoint accepts for a topic-filtered
  // query.
  LOG_RPCS: [
    { url: "https://bsc-rpc.publicnode.com", chunk: 10000 },
    { url: "https://bsc.48.club", chunk: 5000 },
    { url: "https://bsc-mainnet.public.blastapi.io", chunk: 5000 },
  ],

  // --- Fixed schedule (UTC) ---
  SALE_OPEN_TS: 1797076800, // Sat 12 Dec 2026, 12:00 UTC
  SALE_END_TS: 1798632000, // Wed 30 Dec 2026, 12:00 UTC — the verdict: minting closes, outcome is decided
  REFUND_END_TS: 1799841600, // Wed 13 Jan 2027, 12:00 UTC — refund window closes (verdict + 14 days); outcome was Failed (69/5,000)
  // Buyer bounty entry form (Google Form) — the sale-page panel
  // appears by itself at SALE_OPEN_TS + 24h (13 Dec, 12:00 UTC)
  // and closes at sell-out or SALE_END_TS. Fill the form URL as
  // soon as the form exists, any time before 13 Dec; while empty
  // the panel shows its "link appears here" line instead of a
  // button. See ../BOUNTY-FORM-SPEC.md.
  BOUNTY_FORM_URL: "https://docs.google.com/forms/d/e/1FAIpQLSf1V10-p5pE7HB6u3yjoV8bcygw8Vz58-QvGW0yXE_DcIZrCQ/viewform",
  PRELUDE_GATE: 500,

  // --- Contact form (Web3Forms) ---
  // Create a free Web3Forms access key for the project inbox and paste
  // it here before publishing. The destination inbox is configured
  // inside Web3Forms — it is never written on this page.
  WEB3FORMS_ACCESS_KEY: "164fa6a4-2bbf-41c3-8810-93ecd71a142c",
  // Cloudflare Turnstile site key for the contact form (spam protection).
  TURNSTILE_SITE_KEY: "0x4AAAAAAGNKTfR0LzWODpoe",
};

// ---------- shared read failover (window.SymphonyRead) ----------
// Every public read on the site goes through the READ_RPCS pool
// instead of a single endpoint, so one endpoint's hiccup no longer
// blanks a counter or a widget:
//   attempt(fn) — runs fn(provider) against each endpoint in
//     order: one full pass, a short backoff, then a second pass.
//     Resolves true when some endpoint carried the reads to
//     completion, false when every endpoint failed (callers then
//     keep their previous honest fallback: "—", a snapshot, or a
//     visible error). A fresh provider is built per try so a
//     poisoned network-detection cache can never defeat a retry.
//   rawCall(to, data) — the same rotation for a raw JSON-RPC
//     eth_call, for header.js, which also runs on pages that
//     never load ethers.
// The pool starts with READ_RPC (publicnode since 5 Dec 2026 —
// see the note at READ_RPC above), so anything that overrides
// READ_RPC keeps steering the reads.
// Every single try is time-boxed: rawCall aborts its fetch
// after RAW_TIMEOUT_MS and attempt() races fn(provider) against
// ATTEMPT_TIMEOUT_MS. A throttled endpoint that hangs instead
// of failing (the Indonesian-carrier *.binance.org case) is
// therefore skipped within seconds instead of stalling the
// whole rotation.
window.SymphonyRead = (function () {
  const CFG = window.SYMPHONY_CONFIG || {};
  const RAW_TIMEOUT_MS = 4000;
  const ATTEMPT_TIMEOUT_MS = 8000;
  const seen = new Set();
  const urls = [];
  for (const u of [CFG.READ_RPC].concat(CFG.READ_RPCS || [])) {
    if (typeof u === "string" && u && !seen.has(u)) { seen.add(u); urls.push(u); }
  }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  function withTimeout(promise, ms) {
    let timer = null;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("rpc timeout")), ms);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
  }
  async function attempt(fn) {
    for (let pass = 0; pass < 2; pass++) {
      for (const url of urls) {
        try {
          await withTimeout(fn(new ethers.JsonRpcProvider(url)), ATTEMPT_TIMEOUT_MS);
          return true;
        }
        catch (e) { /* try the next endpoint */ }
      }
      if (pass === 0 && urls.length) await sleep(700);
    }
    return false;
  }
  async function rawCall(to, data) {
    let lastErr = null;
    for (let pass = 0; pass < 2; pass++) {
      for (const url of urls) {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), RAW_TIMEOUT_MS);
        try {
          const res = await fetch(url, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to, data }, "latest"] }),
            signal: ctl.signal,
          });
          if (!res.ok) throw new Error("rpc " + res.status);
          const j = await res.json();
          if (!j || !j.result || j.result === "0x") throw new Error("rpc empty");
          return j.result;
        } catch (e) { lastErr = e; }
        finally { clearTimeout(timer); }
      }
      if (pass === 0 && urls.length) await sleep(700);
    }
    throw lastErr || new Error("rpc unavailable");
  }
  return { urls, attempt, rawCall };
})();

// ---------- shared wallet provider (window.SymphonyWallet) ----------
// Every wallet flow (app.js connect, sale.js, market.js) builds its
// ethers BrowserProvider through here, because the Binance app's
// in-app browser answers eth_chainId with an EMPTY STRING — and
// ethers v6 getNetwork() then throws "invalid BigNumberish string:
// empty string", killing Connect before anything else can happen
// (GitHub Issue #3). This helper NEVER throws:
//   provider() resolves { provider } on success, or { error } with
//   "no_wallet" (no injected wallet) / "switch" (the wallet sits on
//   another chain and refused the switch to BSC).
// The chain is probed with a raw eth_chainId request and parsed
// defensively: an empty, invalid or throwing answer means "unknown"
// and does NOT block — the wallet is on BSC, only its eth_chainId
// is broken. The provider itself is then built with the chain
// pinned (staticNetwork), so ethers skips chain detection entirely
// and can never trip over the broken answer later either.
window.SymphonyWallet = (function () {
  const CFG = window.SYMPHONY_CONFIG || {};
  async function provider() {
    if (!window.ethereum || typeof window.ethereum.request !== "function") {
      return { error: "no_wallet" };
    }
    let cid = null; // null = unknown (broken eth_chainId) — proceed
    try {
      const raw = await window.ethereum.request({ method: "eth_chainId" });
      if (typeof raw === "string" && raw.trim() !== "") {
        const n = parseInt(raw, /^0x/i.test(raw) ? 16 : 10);
        if (Number.isFinite(n) && n > 0) cid = n;
      } else if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
        cid = raw;
      }
    } catch (e) { cid = null; }
    if (cid !== null && cid !== CFG.CHAIN_ID) {
      try {
        await window.ethereum.request({
          method: "wallet_switchEthereumChain",
          params: [{ chainId: "0x" + CFG.CHAIN_ID.toString(16) }],
        });
      } catch (e) { return { error: "switch" }; }
    }
    try {
      return { provider: new ethers.BrowserProvider(window.ethereum, CFG.CHAIN_ID, { staticNetwork: true }) };
    } catch (e) {
      try { return { provider: new ethers.BrowserProvider(window.ethereum) }; }
      catch (e2) { return { error: "no_wallet" }; }
    }
  }
  return { provider };
})();
