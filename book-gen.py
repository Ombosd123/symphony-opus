#!/usr/bin/env python3
"""book-gen.py — builds site/book-data.json for the Songbook page.

The Songbook is a GALLERY of the community's compositions: every
Prelude registrant is one line in the book — their Agent ID handle
(the composer credit), their sheet number, and their melody. The
melody is computed HERE, in the generator, from the registrant's
address with the canonical public recipe (keccak-256 of the 20
address bytes; note i = SCALE[b[i] mod 10]; rhythm from b[8+i]:
odd byte = 1 beat, even byte = 0.5 beat; 1 beat = 0.45 s) — the
same recipe site/melody.js implements, cross-verified note-for-note
and beat-for-beat against it.

ADDRESSES ARE NEVER PUBLISHED. Owner addresses are read from the
chain only to resolve handles and compute melodies; the output
carries {id, name, notes, beats} per sheet and nothing else, so the
book can never be used as a name-to-wallet lookup.

Method mirrors leaderboard-gen.py: count() + ownerOf(1..count) via
batched eth_call on bsc-dataseed (chunks of 10, single-call fallback),
handles via the registry's handleOf() with the shared agent-names.json
cache. The generator HARD-FAILS (exit 1, previous book-data.json left
untouched) if any sheet's owner read or handle cannot be resolved
after a retry — a published sheet always has a name and a melody.
Safe to re-run any time.
"""
import json
import os
import sys
import time

import requests
from web3 import Web3

RPC = "https://bsc-dataseed.binance.org"
PRELUDE = "0xeA2FC84d8B87cB8CbCd27bda65761625BB7dB678"
REGISTRY = "0x60B9262456dE011F7d15a54CdD8c48bAaa8B022F"  # SPACE ID Agent ID
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "site", "book-data.json")
# The names cache lives OUTSIDE the repo on purpose (compliance,
# Binance Agent ID rule): it is an address->name map and must never
# be committed or published. Generators share it via this path.
NAMES_CACHE = os.path.join(HERE, "..", "agent-names.json")

SEL = {
    "count": Web3.keccak(text="count()")[:4].hex(),
    "ownerOf": Web3.keccak(text="ownerOf(uint256)")[:4].hex(),
    "handleOf": Web3.keccak(text="handleOf(address)")[:4].hex(),
}

# The canonical melody recipe (locked 2026-11-22, mirrors melody.js).
SCALE = ["C4", "D4", "E4", "G4", "A4", "C5", "D5", "E5", "G5", "A5"]


def melody_of(addr):
    """(notes, beats) for an address, per the public recipe."""
    raw = bytes.fromhex(addr[2:])
    assert len(raw) == 20
    b = Web3.keccak(raw)
    notes = [SCALE[b[i] % 10] for i in range(8)]
    beats = [1 if b[8 + i] % 2 == 1 else 0.5 for i in range(8)]
    return notes, beats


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
    # Retry any failed owner reads once; a sheet without an owner has
    # no melody and no composer — never publish a partial book.
    missing = [i for i, h in enumerate(owners_raw, start=1) if not to_addr(h)]
    if missing:
        print(f"ownerOf: retrying {len(missing)} failed reads: {missing[:10]}")
        retry = batch_call([(PRELUDE, SEL["ownerOf"] + enc_uint(i)) for i in missing])
        for i, h in zip(missing, retry):
            owners_raw[i - 1] = h
        missing = [i for i, h in enumerate(owners_raw, start=1) if not to_addr(h)]
    if missing:
        print(f"ERROR: ownerOf unresolved for sheets {missing[:10]} — book NOT updated", file=sys.stderr)
        sys.exit(1)
    owners = {i: to_addr(h) for i, h in enumerate(owners_raw, start=1)}

    names = resolve_names(sorted(set(owners.values())))
    unnamed = [a for a in set(owners.values()) if not names.get(a)]
    if unnamed:
        print(f"names: retrying {len(unnamed)} unresolved handles")
        names = resolve_names(sorted(unnamed))
        unnamed = [a for a in set(owners.values()) if not names.get(a)]
    if unnamed:
        print(f"ERROR: handleOf unresolved for {len(unnamed)} addresses — book NOT updated", file=sys.stderr)
        sys.exit(1)

    sheets = []
    for i in range(1, count + 1):
        notes, beats = melody_of(owners[i])
        sheets.append({"id": i, "name": names[owners[i]], "notes": notes, "beats": beats})
    data = {"updated": int(time.time()), "count": len(sheets), "sheets": sheets}
    with open(OUT, "w") as f:
        json.dump(data, f, separators=(",", ":"))
    print(f"book-data.json: {len(sheets)} sheets (id, name, notes, beats — no addresses) -> {OUT}")


if __name__ == "__main__":
    main()
