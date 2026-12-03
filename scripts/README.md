# Scripts

Testnet only. Keys stay in the Stellar CLI's own key store; none is in this repository.

## export_events.py: the follow page's event file

There is no hosted indexer. The follow page reads one JSON file per case, made by this script from Stellar RPC.

- **What it reads:** every event of the case funding contract and of its Trustless Work escrow: deposits, funding, approvals (with the approver), releases (with the release signer), disputes, resolutions, credited refunds, result approvals and cancels, pay-ins, claims, pauses.
- **Where it is published:** committed to this repository at `testnet/<case>/events.json` (for the practice run, `testnet/practice/events.json`). The web app serves that file as it is; nothing else is hosted.
- **How often:** the team runs it once a day and after every signing session, and commits the file. It must run at least once every 6 days: SDF's testnet RPC keeps events for 7 days (a retention window of 120,960 ledgers), and the script refuses to run, writing nothing, if events it has not yet exported are already gone.
- **What the page shows:** `last_ledger` (the latest ledger the export covered) and `exported_at` (UTC), next to the events, so a reader can see how fresh the page is. For the current state of a step the page also reads `get_escrow`.
- **Transaction links:** each event carries `tx_hash`, its transaction's hash from RPC `getEvents` (the Stellar CLI's decoded output drops it), so the page links every approval, release and claim to its transaction in an explorer.
- **Incremental:** each run adds only new events (by RPC id), so history older than the retention window stays in the file once exported.

```bash
# first run, from the ledger the case contract was deployed in
scripts/export_events.py --case C... --escrow C... --out testnet/<case>/events.json --from-ledger <ledger>
# every later run
scripts/export_events.py --case C... --escrow C... --out testnet/<case>/events.json
```

Needs Python 3, curl and the Stellar CLI.

## practice.sh

Practice deployment with team stand-in keys for the outside people. See `testnet/practice/README.md`.
