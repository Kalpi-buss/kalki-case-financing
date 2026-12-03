#!/usr/bin/env python3
"""Export a case's contract events to one JSON file for the follow page.

No hosted indexer: the team runs this (daily, and after every signing session)
and commits the file. It reads events of the case funding contract and its
Trustless Work escrow from Stellar RPC with the Stellar CLI, and adds only new
ones to the file, so history older than the RPC's retention window (7 days on
SDF's testnet RPC) stays in the file once exported.

    scripts/export_events.py --case C... --escrow C... --out testnet/<case>/events.json \\
        [--from-ledger N] [--network testnet]

The file holds: network, contract ids, exported_at (UTC), last_ledger (the
latest ledger the export covered) and events sorted by their RPC id, each with
its transaction hash (tx_hash), so the page can link the approval or release. The follow
page shows last_ledger and exported_at, so a reader sees how fresh it is.
"""
import argparse
import datetime
import json
import os
import subprocess
import sys

RPC = {"testnet": "https://soroban-testnet.stellar.org"}
WINDOW = 9_999  # RPC scans at most 10,000 ledgers per request


def rpc(network, method, params=None):
    msg = {"jsonrpc": "2.0", "id": 1, "method": method}
    if params is not None:
        msg["params"] = params
    body = json.dumps(msg)
    out = subprocess.run(["curl", "-sS", "--max-time", "30", RPC[network], "-H",
                          "Content-Type: application/json", "-d", body],
                         capture_output=True, text=True)
    if out.returncode != 0:
        sys.exit(f"RPC {method} failed: {out.stderr.strip()}")
    reply = json.loads(out.stdout)
    if "error" in reply:
        sys.exit(f"RPC {method} failed: {reply['error']}")
    return reply["result"]


def tx_hashes(network, ids, start):
    """RPC id -> transaction hash for the same scan the CLI made. The CLI's
    decoded output drops the hash; getEvents keeps it."""
    res = rpc(network, "getEvents", {
        "startLedger": start,
        "filters": [{"type": "contract", "contractIds": ids}],
        "pagination": {"limit": 1000},
    })
    return {e["id"]: e.get("txHash") for e in res.get("events", [])}


def fetch(network, ids, start):
    cmd = ["stellar", "events", "--network", network, "--start-ledger", str(start),
           "--output", "json", "--count", "1000"]
    for i in ids:
        cmd += ["--id", i]
    out = subprocess.run(cmd, capture_output=True, text=True)
    if out.returncode != 0:
        sys.exit(f"stellar events failed at ledger {start}: {out.stderr.strip()}")
    return [json.loads(line) for line in out.stdout.splitlines() if line.startswith("{")]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--case", required=True)
    ap.add_argument("--escrow", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--from-ledger", type=int, help="first run only: the deploy ledger")
    ap.add_argument("--network", default="testnet", choices=sorted(RPC))
    a = ap.parse_args()

    ids = [a.case, a.escrow]
    old = {"events": [], "last_ledger": None}
    if os.path.exists(a.out):
        with open(a.out) as f:
            old = json.load(f)
        if sorted(old.get("contracts", [])) != sorted(ids):
            sys.exit(f"{a.out} holds other contracts: {old.get('contracts')}")
    start = (old["last_ledger"] + 1) if old["last_ledger"] else a.from_ledger
    if not start:
        sys.exit("first run: pass --from-ledger (the ledger the case contract was deployed in)")

    health = rpc(a.network, "getHealth")
    latest, oldest = health["latestLedger"], health["oldestLedger"]
    if start < oldest:
        sys.exit(f"events from ledger {start} to {oldest - 1} are no longer kept by the RPC: "
                 f"the export ran too late. Nothing written.")

    seen = {e["id"] for e in old["events"]}
    new = []
    s = start
    while s <= latest:
        got = fetch(a.network, ids, s)
        fresh = [e for e in got if e["id"] not in seen]
        if fresh:
            hashes = tx_hashes(a.network, ids, s)
            for e in fresh:
                e["tx_hash"] = hashes.get(e["id"])
        for e in fresh:
            seen.add(e["id"])
        new += fresh
        if not got:
            s += WINDOW  # nothing in this scan window
        elif fresh and len(got) >= 1000:
            s = max(e["ledger"] for e in got)  # a full page: re-read its last ledger
        else:
            s = max(e["ledger"] for e in got) + 1

    doc = {
        "network": a.network,
        "contracts": ids,
        "exported_at": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "last_ledger": latest,
        "events": sorted(old["events"] + new, key=lambda e: e["id"]),
    }
    os.makedirs(os.path.dirname(a.out) or ".", exist_ok=True)
    tmp = a.out + ".tmp"
    with open(tmp, "w") as f:
        json.dump(doc, f, indent=1)
        f.write("\n")
    os.replace(tmp, a.out)
    print(f"{len(new)} new events, {len(doc['events'])} in all, up to ledger {latest}: {a.out}")


if __name__ == "__main__":
    main()
