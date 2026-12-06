# SYMPHONY ($OPUS)

**Open Score — every note on-chain.**

SYMPHONY is an on-chain musical identity and collaborative composition
ecosystem powered by Binance Agent ID. Every holder's address derives its
own eight-note melody; every registrant becomes one line in the Songbook,
the community's shared score; and check-ins, badges and Music Passports
record each member's participation in a work that grows with the community.

Underneath the music runs a community fair-mint on BNB Chain. Every rule of
the sale — prices, splits, deadlines, refunds — is enforced by immutable,
verified smart contracts. No hidden treasury cut, no manual distribution,
no promises: the score is open, and anyone can read it.

Edition 1 is **Rhapsody No. 1**.

**For AI agents:** the machine-readable brief lives at
[symphony-opus.pages.dev/agent-brief.txt](https://symphony-opus.pages.dev/agent-brief.txt)
(plain-language version: [/brief](https://symphony-opus.pages.dev/brief)) —
status, contract addresses, and the exact calls, updated at every phase change.

## How it works in 60 seconds

1. **Connect and register** — a wallet holding a Binance Agent ID registers
   for Prelude, free (gas only), one per Agent ID. The address itself derives
   an eight-note melody by a public recipe; the melody is printed on the
   holder's Music Passport and entered as one line in the community Songbook.
2. **Check in daily** — Soundcheck check-ins build a streak and earn soulbound
   badges; a 14-day streak mints Opus Magnum, a share of the 30,000,000 OPUS
   community pool.
3. **Buy only if you choose** — when the sale opens on 12 Dec 2026, a Mint
   Pass claims a flat 68,100 OPUS if the sale graduates at the 30 Dec 2026
   verdict — and every buyer is refunded 100% if it does not. The contracts
   hold the funds and enforce the rules; no step requires trusting the team.

![The Songbook rendered live — every registrant is one staff line](docs/songbook-live-2026-12-02.png)

*The Songbook as rendered live on 2 Dec 2026 — 825 registrant lines at
capture time. The page renders its catalog in the browser from
[book-data.json](https://symphony-opus.pages.dev/book-data.json); that JSON
is the machine-readable catalog (sheet number, composer name, notes and
beats — no wallet addresses are published).*

## How it works — four stages

1. **Prelude** — Free registration for Agent ID holders (gas only). Each
   registrant receives a soulbound Prelude Pass. Registration closes when the
   sale opens, on 12 Dec 2026 at 12:00 UTC. **Hard gate: the sale opens only if
   at least 500 Prelude registrants have registered by that moment. Below 500,
   the sale does not open.**
2. **Soundcheck** — Free daily check-ins for all Agent ID holders. Streaks of
   1 / 3 / 7 / 14 days earn soulbound badges; completing the full set earns the
   OPUS MAGNUM. A broken streak can be repaired once for 0.1 USDT.
3. **The Sale — Rhapsody No. 1** — 12–30 Dec 2026. 5,000 Passes, sold in USDT,
   max 10 per wallet. The first 24 hours are reserved for Prelude registrants.
4. **Verdict & Claims** — A single verdict moment: **30 Dec 2026, 12:00 UTC.**
   If all 5,000 Passes sold, the liquidity pool opens and burn-to-claim begins.
   If not, every buyer is refunded **100%** (refund window 30 Dec 2026 –
   13 Jan 2027).

## Economics

| | |
|---|---|
| Passes | 5,000 (max 10 per wallet) |
| Tier 1 — Overture (Pass 1–1,500) | 1 USDT → 68,100 OPUS |
| Tier 2 — Crescendo (Pass 1,501–4,500) | 1.5 USDT → 68,100 OPUS |
| Tier 3 — Finale (Pass 4,501–5,000) | 2 USDT → 68,100 OPUS |
| Full raise | 7,000 USDT |
| Split | 90% liquidity pool / 10% treasury (TreasuryVault) |
| Token supply | 600,000,000 OPUS (plain ERC-20, no transfer tax) |
| Pool at graduation | 159,500,000 OPUS + 6,300 USDT on PancakeSwap V2, LP burned |

Claims are burn-to-claim, one NFT per transaction. Pass holders choose
**Premiere** (100% immediately) or **Encore** (50% immediately + 50% vested
over 60 days, plus a pro-rata bonus and a soulbound SCHERZO key — one per
wallet — recording a guaranteed Overture seat in Season 2, *Scherzo*, if it
opens).

Full design details are documented in the contract source code, which is the
authoritative specification.

## Partnerships

SYMPHONY is the first **Perk Partner of AgentQuest**: AgentQuest badge holders
who claim a Pass receive **+5,000 OPUS per Pass** (max 10 Passes per wallet),
paid in the same claim transaction. The perk is enforced by the sale contract
itself — the AgentQuest badge registry is bound once by the deployer — and is
funded by a fenced 10,000,000 OPUS pool inside the 25,000,000 OPUS referral
envelope (the sale referral itself is capped at 15,000,000 OPUS). The pool
divides into exactly 2,000 whole bonuses, is paid first-come at claim, and
only if the sale graduates.

## For integrators — VERS, a public activity credit

**VERS** is a soulbound ERC-20 — non-transferable, like REST — minted only inside `SymphonySale.buy()`:
**10 VERS per 1 USDT** of primary Pass purchases (10 / 15 / 20 per Pass across
the tiers). It is never sold by the project, has no liquidity pool and no
price, and it does **not** travel with a Pass traded on the official market —
VERS stays with the wallet that did the primary buying — it cannot be sent
anywhere at all. A wallet's VERS balance is therefore a public record of
primary participation that cannot be bought, sold, or moved.

Any project may read it, permissionlessly: one `balanceOf(address)` call on
VersToken (address published here on the 6 Dec 2026 phase-2 deployment). Gate
a perk, weight a reward, or recognise early supporters — the same pattern by
which SYMPHONY reads AgentQuest badges for its +5,000 OPUS per Pass bonus. No
permission, listing, or fee is involved. If the sale graduates and Season 2
(Scherzo) opens, VERS converts 1:1 into that season's activity token.

## Contracts

All contracts are immutable (no owner withdrawal, no pause, no upgrade) and
compiled with solc 0.8.38, optimizer 200, EVM paris.

| Contract | Phase | Status |
|---|---|---|
| TreasuryVault | 1 | Deployed — 0x4d32E4a76C7389445F9CB76f7098E4D50E0503A7 (Sourcify exact match) |
| PreludeRegistry | 1 | Deployed — 0xeA2FC84d8B87cB8CbCd27bda65761625BB7dB678 (Sourcify exact match) |
| Soundcheck | 1 | Deployed — 0xf29BB5C9266e4bD829be23cC9878e241fb85DD71 (Sourcify exact match) |
| OpusToken | 2 | Built and tested — deployment 6 Dec 2026 |
| SymphonyPass | 2 | Built and tested — deployment 6 Dec 2026 |
| SymphonySale | 2 | Built and tested — deployment 6 Dec 2026 |
| SymphonyMarket | 2 | Built and tested — deployment 6 Dec 2026 |
| TeamVesting | 2 | Built and tested — deployment 6 Dec 2026 |
| OpusDistributor | 2 | Built and tested — deployment 6 Dec 2026 |
| OpusPresale | 2 | Built and tested — deployment 6 Dec 2026 |
| ScherzoKey | 2 | Built and tested — deployment 6 Dec 2026 |
| VersToken | 2 | Built and tested — deployment 6 Dec 2026 |
| RestToken | 2 | Built and tested — deployment 6 Dec 2026 |

## Repository layout

- `contracts/` — all Solidity sources (phase 1 + phase 2)
- `site/` — the static website (deployed to Cloudflare Pages)
- `mocks/` — test-only mock contracts (Agent ID, USDT, PancakeSwap) used by
  the harnesses; never deployed
- `build.mjs`, `test.mjs`, `test2.mjs`, `sound-test.mjs`, `intro-test.mjs` —
  local build and test harnesses (329 assertions across the two contract
  suites — 103 phase 1 + 226 phase 2, all passing)

## Links

- X: https://x.com/symphonyopus
- Website: https://symphony-opus.pages.dev
- Perk Partner: AgentQuest — https://zainumq.github.io/agentquest/
- Chain: BNB Chain (BSC, chainId 56)

## Security

- Vulnerability reports: see `SECURITY.md`.
- An internal security review of all 13 contracts (30 Nov 2026) is
  summarized in `AUDIT-2026-11-30.md` — an internal review by the
  development team, published in full; it is not a third-party audit.

## License

MIT — see `LICENSE`.
