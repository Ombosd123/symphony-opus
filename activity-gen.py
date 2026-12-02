#!/usr/bin/env python3
"""activity-gen.py — builds site/activity-data.json for the header
notification panel's activity feed.

Rows come from BadgeMinted events on Soundcheck (a badge exists in
a wallet only because this event fired — the mint IS the claim).
The scan is incremental: the JSON stores lastBlock and each run
only reads newer blocks, merging into a rolling list (newest
first, capped). Buys (sale / presale / market) join the same file
after the phase-2 deploy — the panel renders a "buys" group only
when rows exist, and sellers are never recorded, only buyers.

Log reads need an eth_getLogs-capable endpoint (bsc-dataseed
refuses log queries), so the scan fails over across endpoints in
chunks, mirroring the site's own LOG_RPCS policy. Names resolve
via the registry's handleOf() with the shared agent-names.json
cache, exactly like book-gen.py.
"""
import json
import os
import time

import requests
from web3 import Web3

DATASEED = "https://bsc-dataseed.binance.org"
LOG_RPCS = [
    "https://bsc.mytokenpocket.vip",
    "https://bsc-rpc.publicnode.com",
    "https://bsc-mainnet.public.blastapi.io",
    "https://bsc.48.club",
]
SOUNDCHECK = "0xf29BB5C9266e4bD829be23cC9878e241fb85DD71"
REGISTRY = "0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F"  # SPACE ID Agent ID
START_BLOCK = 134_900_000  # safely before the 22 Nov 2026 phase-1 deploy
CHUNK = 5000
CAP = 60
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "site", "activity-data.json")
# The names cache lives OUTSIDE the repo on purpose (compliance,
# Binance Agent ID rule): it is an address->name map and must never
# be committed or published. Generators share it via this path.
NAMES_CACHE = os.path.join(HERE, "..", "agent-names.json")

TOPIC_BADGE = "0x" + Web3.keccak(text="BadgeMinted(address,uint8,uint256)").hex()
SEL_HANDLE = Web3.keccak(text="handleOf(address)")[:4].hex()


def enc_addr(a):
    return a.lower().replace("0x", "").rjust(64, "0")


def block_number():
    r = requests.post(DATASEED, json={"jsonrpc": "2.0", "id": 1,
                                      "method": "eth_blockNumber", "params": []},
                      timeout=30)
    r.raise_for_status()
    return int(r.json()["result"], 16)


_endpoints = list(LOG_RPCS)


def get_logs(from_b, to_b):
    """One chunk, failing over across log endpoints. The endpoint
    that served the last chunk is tried first (they differ wildly
    in mood), timeouts stay short so a hanging endpoint costs
    seconds, not minutes. Raises if no endpoint can serve it."""
    last_err = None
    for rpc in list(_endpoints):
        try:
            r = requests.post(rpc, json={
                "jsonrpc": "2.0", "id": 1, "method": "eth_getLogs",
                "params": [{"fromBlock": hex(from_b), "toBlock": hex(to_b),
                            "address": SOUNDCHECK, "topics": [TOPIC_BADGE]}],
            }, timeout=12)
            r.raise_for_status()
            j = r.json()
            if "error" in j:
                raise RuntimeError(str(j["error"]))
            _endpoints.remove(rpc)
            _endpoints.insert(0, rpc)
            return j.get("result") or []
        except Exception as e:  # try the next endpoint
            last_err = e
            time.sleep(0.3)
    raise RuntimeError(f"all log endpoints failed for {from_b}-{to_b}: {last_err}")


def resolve_names(addrs):
    try:
        cache = json.load(open(NAMES_CACHE, encoding="utf-8"))
    except Exception:
        cache = {}
    todo = [a for a in addrs if a not in cache]
    for i in range(0, len(todo), 10):
        chunk = todo[i:i + 10]
        payload = [{"jsonrpc": "2.0", "id": j, "method": "eth_call",
                    "params": [{"to": REGISTRY, "data": "0x" + SEL_HANDLE + enc_addr(a)},
                               "latest"]}
                   for j, a in enumerate(chunk)]
        try:
            r = requests.post(DATASEED, json=payload, timeout=30)
            r.raise_for_status()
            for j, item in enumerate(sorted(r.json(), key=lambda x: x["id"])):
                res = item.get("result") or "0x"
                name = ""
                if len(res) > 130:
                    ln = int(res[66:130], 16)
                    name = bytes.fromhex(res[130:130 + ln * 2]).decode("utf-8", "replace")
                cache[chunk[j]] = name
        except Exception:
            for a in chunk:
                cache.setdefault(a, "")
        time.sleep(0.15)
    json.dump(cache, open(NAMES_CACHE, "w", encoding="utf-8"),
              ensure_ascii=False, indent=1, sort_keys=True)
    return cache


def main():
    try:
        state = json.load(open(OUT, encoding="utf-8"))
        badges = state.get("badges", [])
        last = int(state.get("lastBlock", START_BLOCK - 1))
        buys = state.get("buys", [])
    except Exception:
        badges, last, buys = [], START_BLOCK - 1, []
    # Compliance (Binance Agent ID rule): published rows never carry
    # wallet addresses — scrub any an older file still holds.
    for x in badges:
        x.pop("addr", None)
    # DESIGN CONSTRAINT for the 7 Dec buys extension (set 1 Dec 2026):
    # buys rows must NEVER carry full wallet addresses. Unique-buyer
    # counts are computed here, generator-side, and published as
    # aggregates; feed rows carry name + amount + time only.
    # (verdict.js still expects buys[].addr for its unique-buyer Set —
    # reconcile that when the buys scanner is built on 7 Dec.)
    head = block_number()
    if head <= last:
        print(f"activity-gen: already at head {head}, nothing to scan")
        return
    # Resilient scan (fixed 2 Dec 2026): every chunk is retried with
    # backoff, and progress is persisted after EACH chunk. The old
    # all-or-nothing version wrote state only at the very end, so one
    # unreachable chunk discarded the whole run — when the log
    # endpoints turned flaky on 1 Dec, the watermark froze at
    # 136,661,434 and the panel's badge feed went stale while every
    # cron run kept "succeeding" around it. Now a dead chunk stops
    # the scan gracefully at the last completed block and the next
    # run resumes from there.
    b = last + 1
    total_fresh = 0
    while b <= head:
        e = min(b + CHUNK - 1, head)
        logs = None
        for attempt in range(4):
            try:
                logs = get_logs(b, e)
                break
            except Exception as ex:
                wait = 2 ** attempt
                print(f"activity-gen: chunk {b}-{e} attempt {attempt + 1} "
                      f"failed ({ex}); retry in {wait}s", flush=True)
                time.sleep(wait)
        if logs is None:
            print(f"activity-gen: chunk {b}-{e} unreachable after retries "
                  f"— keeping partial progress at block {b - 1}", flush=True)
            break
        fresh = []
        for log in logs:
            fresh.append({
                "addr": "0x" + log["topics"][1][-40:],
                "badge": int(log["topics"][2], 16),
                "id": int(log["data"], 16),
                "block": int(log["blockNumber"], 16),
                "log": int(log["logIndex"], 16),
            })
        if fresh:
            names = resolve_names(sorted({x["addr"] for x in fresh}))
            for x in fresh:
                x["name"] = names.get(x["addr"], "")
                del x["log"]
                del x["addr"]  # internal join key only — never published
            badges = fresh + badges
            badges.sort(key=lambda x: -x["block"])
            badges = badges[:CAP]
            total_fresh += len(fresh)
        last = e
        state = {"updated": int(time.time()), "lastBlock": last,
                 "badges": badges, "buys": buys}
        json.dump(state, open(OUT, "w", encoding="utf-8"),
                  ensure_ascii=False, indent=1)
        b = e + 1
    print(f"activity-gen: scanned to {last} (head {head}), "
          f"+{total_fresh} badge mints, {len(badges)} rows kept")


if __name__ == "__main__":
    main()
