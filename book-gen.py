#!/usr/bin/env python3
"""book-gen.py — builds site/book-data.json for the Songbook page.

Every Prelude registrant is one sheet in the book: tokenId (the sheet
number), owner address, and the Agent ID handle. The melody itself is
NOT stored — the page derives it in the browser from the address with
the canonical recipe (site/melody.js), so the book can never disagree
with the chain or with a visitor's own melody card.

Method mirrors leaderboard-gen.py: count() + ownerOf(1..count) via
batched eth_call on bsc-dataseed (chunks of 10, single-call fallback),
handles via the registry's handleOf() with the shared agent-names.json
cache. Safe to re-run any time.
"""
import json
import os
import time

import requests
from web3 import Web3

RPC = "https://bsc-dataseed.binance.org"
PRELUDE = "0xeA2FC84d8B87cB8CbCd27bda65761625BB7dB678"
REGISTRY = "0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F"  # SPACE ID Agent ID
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "site", "book-data.json")
NAMES_CACHE = os.path.join(HERE, "agent-names.json")

SEL = {
    "count": Web3.keccak(text="count()")[:4].hex(),
    "ownerOf": Web3.keccak(text="ownerOf(uint256)")[:4].hex(),
    "handleOf": Web3.keccak(text="handleOf(address)")[:4].hex(),
}


def enc_addr(a):
    return a.lower().replace("0x", "").rjust(64, "0")


def enc_uint(n):
    return format(n, "064x")


def single_call(to, data):
    r = requests.post(RPC, json={"jsonrpc": "2.0", "id": 1, "method": "eth_call",
                                 "params": [{"to": to, "data": "0x" + data}, "latest"]},
                      timeout=30)
    r.raise_for_status()
    return r.json().get("result")


def batch_call(calls):
    results = [None] * len(calls)
    B = 10
    for i in range(0, len(calls), B):
        chunk = calls[i:i + B]
        payload = [
            {"jsonrpc": "2.0", "id": j, "method": "eth_call",
             "params": [{"to": to, "data": "0x" + data}, "latest"]}
            for j, (to, data) in enumerate(chunk)
        ]
        try:
            r = requests.post(RPC, json=payload, timeout=60)
            r.raise_for_status()
            by_id = {it["id"]: it.get("result") for it in r.json() if it.get("id") is not None}
            for j in range(len(chunk)):
                results[i + j] = by_id.get(j)
        except Exception:
            pass
        for j, (to, data) in enumerate(chunk):
            if results[i + j] is None:
                try:
                    results[i + j] = single_call(to, data)
                except Exception:
                    results[i + j] = None
                time.sleep(0.05)
        time.sleep(0.1)
    return results


def to_int(h):
    return int(h, 16) if h and h != "0x" else 0


def to_addr(h):
    return "0x" + h[-40:].lower() if h else None


def decode_str(h):
    if not h or h == "0x":
        return ""
    try:
        b = bytes.fromhex(h[2:])
        off = int.from_bytes(b[:32], "big")
        ln = int.from_bytes(b[off:off + 32], "big")
        return b[off + 32:off + 32 + ln].decode("utf-8", "replace")
    except Exception:
        return ""


def resolve_names(addrs):
    cache = {}
    if os.path.exists(NAMES_CACHE):
        try:
            cache = json.load(open(NAMES_CACHE))
        except Exception:
            cache = {}
    todo = [a for a in addrs if a not in cache]
    if todo:
        raw = batch_call([(REGISTRY, SEL["handleOf"] + enc_addr(a)) for a in todo])
        for a, h in zip(todo, raw):
            name = decode_str(h)
            if name:
                cache[a] = name
        with open(NAMES_CACHE, "w") as f:
            json.dump(cache, f, indent=0, sort_keys=True)
        print(f"names: resolved {len(todo)} new, cache holds {len(cache)}")
    return cache


def main():
    count = to_int(batch_call([(PRELUDE, SEL["count"])])[0])
    print(f"registrants (count): {count}")
    owners_raw = batch_call([(PRELUDE, SEL["ownerOf"] + enc_uint(i)) for i in range(1, count + 1)])
    sheets = []
    for i, h in enumerate(owners_raw, start=1):
        a = to_addr(h)
        if a:
            sheets.append({"id": i, "addr": a})
    names = resolve_names(sorted({s["addr"] for s in sheets}))
    named = 0
    for s in sheets:
        n = names.get(s["addr"], "")
        s["name"] = n
        if n:
            named += 1
    data = {"updated": int(time.time()), "count": len(sheets), "sheets": sheets}
    with open(OUT, "w") as f:
        json.dump(data, f, separators=(",", ":"))
    print(f"book-data.json: {len(sheets)} sheets, {named} named -> {OUT}")


if __name__ == "__main__":
    main()
