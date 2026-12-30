#!/usr/bin/env python3
"""status-gen.py — builds site/status.json, the machine-readable
state of SYMPHONY for other agents and tools.

The human site renders these same numbers from the contracts; this
file is the stable, JSON form of them, at one fixed address:
https://symphony-opus.pages.dev/status.json — the agent brief
points at it. Fields whose contracts do not exist yet stay null —
the file is valid and truthful at every phase, never a placeholder
with invented numbers.

Sources, in order of authority:
  - PreludeRegistry count() read live via eth_call (bsc-dataseed,
    the read endpoint the other generators use; STATUS_GEN_RPC
    overrides it, for tests).
  - Soundcheck totals from site/leaderboard-data.json, the daily
    leaderboard build's own contract scan — reused instead of a
    second event rescan. If that file is missing, the soundcheck
    fields stay null.
  - Sale / presale state read live ONLY when their addresses exist
    in site/config.js (they land on the 7 Dec 2026 deploy); before
    that, totalSold / tier / presaleOpen stay null.
  - Schedule constants (gate, sale open, verdict, registration
    close) come from site/config.js, the same source the site
    renders — parsed, not duplicated.

Refreshed by the 4-hourly score-chart cron (score-chart-update.py
runs this after its own update, exactly like activity-gen.py) and
safe to re-run any time. STATUS_GEN_OUT overrides the output path
(for tests); production writes site/status.json beside this file.
"""
import json
import os
import re
import time

import requests

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.join(HERE, "site")
OUT = os.environ.get("STATUS_GEN_OUT") or os.path.join(SITE, "status.json")
RPC = os.environ.get("STATUS_GEN_RPC") or "https://bsc-dataseed.binance.org"
READ_RPCS = [RPC,
             "https://bsc-rpc.publicnode.com",
             "https://bsc.48.club",
             "https://bsc-mainnet.public.blastapi.io"]

# Function selectors (keccak256 of the signature, first 4 bytes).
SEL_COUNT = "06661abd"        # count()
SEL_TOTAL_SOLD = "9106d7ba"   # totalSold()
SEL_IS_OPEN = "47535d7b"      # isOpen()
SEL_TOTAL_MINTED = "a2309ff8" # totalMinted() (PublicSeat)
SEL_OUTCOME = "27793f87"      # outcome() 0=Undecided 1=Graduated 2=Failed
SEL_REFUND_END = "c8fb6c6b"   # refundEnd()

TOTAL_PASSES = 5000
T1_END = 1500
T2_END = 4500


def parse_config():
    src = open(os.path.join(SITE, "config.js")).read()

    def addr(key):
        m = re.search(key + r':\s*"([^"]*)"', src)
        return (m.group(1) or None) if m else None

    def num(key, default=None):
        m = re.search(key + r":\s*(\d+)", src)
        return int(m.group(1)) if m else default

    return {
        "prelude": addr("PRELUDE_ADDRESS"),
        "soundcheck": addr("SOUNDCHECK_ADDRESS"),
        "vault": addr("VAULT_ADDRESS"),
        "sale": addr("SALE_ADDRESS"),
        "pass": addr("PASS_ADDRESS"),
        "vers": addr("VERS_ADDRESS"),
        "rest": addr("REST_ADDRESS"),
        "presale": addr("PRESALE_ADDRESS"),
        "market": addr("MARKET_ADDRESS"),
        "seat": addr("SEAT_ADDRESS"),
        "sale_open": num("SALE_OPEN_TS"),
        "sale_end": num("SALE_END_TS"),
        "gate": num("PRELUDE_GATE", 500),
    }


def eth_call(to, data):
    """One eth_call, failing over across the read pool. Returns the
    raw hex result, or None when every endpoint failed."""
    for url in READ_RPCS:
        try:
            r = requests.post(url, json={
                "jsonrpc": "2.0", "id": 1, "method": "eth_call",
                "params": [{"to": to, "data": "0x" + data}, "latest"],
            }, timeout=20)
            r.raise_for_status()
            j = r.json()
            if j.get("result"):
                return j["result"]
        except Exception:
            continue
    return None


def call_uint(to, selector):
    res = eth_call(to, selector)
    return int(res, 16) if res else None


def call_bool(to, selector):
    v = call_uint(to, selector)
    return None if v is None else bool(v)


def tier_of(sold):
    """Tier of the NEXT Pass to sell (1-based positions)."""
    if sold is None or sold >= TOTAL_PASSES:
        return None
    if sold < T1_END:
        return 1
    if sold < T2_END:
        return 2
    return 3


def main():
    cfg = parse_config()
    now = int(time.time())

    registrants = call_uint(cfg["prelude"], SEL_COUNT) if cfg["prelude"] else None

    # Soundcheck totals from the leaderboard build's own scan.
    sc_total = None
    sc_unique = None
    try:
        lb = json.load(open(os.path.join(SITE, "leaderboard-data.json")))
        sc_unique = lb.get("checkers")
        sc_total = sum(int(c.get("total", 0)) for c in lb.get("checkin", []))
    except Exception:
        pass

    # Sale state — only once the contract exists.
    total_sold = None
    presale_open = None
    outcome = None
    refund_end = None
    if cfg["sale"]:
        total_sold = call_uint(cfg["sale"], SEL_TOTAL_SOLD)
        outcome = call_uint(cfg["sale"], SEL_OUTCOME)
        refund_end = call_uint(cfg["sale"], SEL_REFUND_END)
    if cfg["presale"]:
        presale_open = call_bool(cfg["presale"], SEL_IS_OPEN)

    # PublicSeat count, read live like the sale count. Without this the
    # 4-hourly regeneration erases any seat field added by hand (e.g. by
    # the daily 04:11 UTC anchor), and agents following the brief to
    # status.json see no seat at all.
    seat_minted = call_uint(cfg["seat"], SEL_TOTAL_MINTED) if cfg["seat"] else None

    # Opus Magnum count from the roster the Magnum watch maintains.
    magnum_count = None
    magnum_updated = None
    try:
        roster = json.load(open(os.path.join(SITE, "maestros-data.json")))
        magnum_count = len(roster.get("holders", []))
        magnum_updated = roster.get("updated")
    except Exception:
        pass

    # Phase from deployment state + the fixed schedule + the on-chain
    # outcome once the verdict has passed. Outcome is authoritative:
    # Failed inside the refund window is "refund-open" (the state
    # since 30 Dec 2026, 69/5,000), after it "refund-closed";
    # Graduated is "graduated"; undecided past the verdict stays
    # "verdict" (finalize() not yet called). If the outcome read
    # fails past the verdict, fall back to the schedule alone:
    # inside verdict+14d report "refund-open" only when the known
    # outcome is Failed — otherwise "verdict", never a guess.
    if not cfg["sale"]:
        phase = "prelude"
    elif cfg["sale_open"] and now < cfg["sale_open"]:
        phase = "sale-deployed"
    elif cfg["sale_end"] and now < cfg["sale_end"]:
        phase = "sale-open"
    elif outcome == 1:
        phase = "graduated"
    elif outcome == 2:
        end = refund_end or ((cfg["sale_end"] or 0) + 14 * 86400)
        phase = "refund-open" if now <= end else "refund-closed"
    else:
        phase = "verdict"

    payload = {
        "updated": now,
        "phase": phase,
        "prelude": {
            "registrants": registrants,
            "gate": cfg["gate"],
            "gateCleared": (registrants is not None and cfg["gate"] is not None
                            and registrants >= cfg["gate"]),
            "registrationClosesUtc": cfg["sale_open"],
        },
        "soundcheck": {
            "totalCheckIns": sc_total,
            "uniqueCheckers": sc_unique,
        },
        "sale": {
            "opensUtc": cfg["sale_open"],
            "verdictUtc": cfg["sale_end"],
            "totalSold": total_sold,
            "tier": tier_of(total_sold),
            "presaleOpen": presale_open,
            "outcome": {0: "undecided", 1: "graduated",
                        2: "failed"}.get(outcome),
            "refundEndUtc": refund_end,
        },
        "publicSeat": {
            "contract": cfg["seat"],
            "totalMinted": seat_minted,
            "cap": 5000,
        },
        "magnum": {
            "count": magnum_count,
            "rosterUpdated": magnum_updated,
        },
        "contracts": {
            "phase1": {
                "preludeRegistry": cfg["prelude"],
                "soundcheck": cfg["soundcheck"],
                "treasuryVault": cfg["vault"],
            },
            "phase2": {
                "symphonySale": cfg["sale"],
                "symphonyPass": cfg["pass"],
                "versToken": cfg["vers"],
                "restToken": cfg["rest"],
                "opusPresale": cfg["presale"],
                "symphonyMarket": cfg["market"],
                "publicSeat": cfg["seat"],
            },
        },
    }
    with open(OUT, "w") as fh:
        json.dump(payload, fh, indent=1)
        fh.write("\n")
    print(f"status.json: phase={phase} registrants={registrants} "
          f"totalSold={total_sold} presaleOpen={presale_open}")


if __name__ == "__main__":
    main()
