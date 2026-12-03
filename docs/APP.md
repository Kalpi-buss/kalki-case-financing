# Web app (phase 0)

The three screens the SOW promises (Deliverable 4), in the Scaffold Stellar layout: the app in `src/`, the TypeScript client generated from the case funding contract in `packages/client`. Stellar testnet and test tokens only. Every page carries the strip "Practice: test money, stand-in keys for the outside people".

| Screen | Route | What it does |
|---|---|---|
| 1. Wallet and USDC set-up | `/` | What this is in four steps; connect a Stellar wallet through Stellar Wallets Kit (Freighter, xBull, Albedo, LOBSTR, Hana and others); add the test token trustline in one click; test XLM and token balances |
| 2. Case pages | `/cases`, `/cases/<id>` | The list of listings, then "Deposit and claim": deposits against the target, your part, the risks above the button, amount and confirm sheet, refund when the target is missed, the result and its 24-hour wait, claim when the result is final or the end date passes, terms read from the contract, what can happen to the money |
| 3. Follow | `/cases/<id>/follow` | One row per step: court entry, approvals (who, with the transaction), release (outside signer or backup, amount to the law firm, transaction) or return (dispute, resolver multisig, credited amount), explorer link. Then the case log, a solvency line read from the contract and a download of the events |

## Outside signers: on hold

The real outside signer and named backup are on hold. Every listing the app shows is a practice listing where both outside keys are team stand-in keys, and the app says so wherever it names them ("Outside signer: stand-in (practice)", "Named backup: stand-in (practice)"). No outside person's name or key is in the app. When the replay listing exists, its signers come from the signers file.

## Where the numbers come from

- **Listings:** `public/cases.json`, public addresses only. `practice-1` is the PR #25 deployment; `practice-app-a` and `practice-app-b` are made by `e2e/listing.sh` for the end-to-end test.
- **Contract state:** read live from testnet RPC by simulating the contract's read functions (`terms`, `state`, `backer`, `claimable`, `pending_result`, `result`, `paused`, `paused_until` when PR #26 is deployed, `solvency`) and the escrow's `get_escrow`. Reads decode without the contract spec, so the first practice deployment (an earlier build) reads too.
- **Writes:** deposit, refund and claim go through the generated client in `packages/client`, signed in the person's wallet.
- **Events (follow page):** the exported events file (`scripts/export_events.py`, PR #28) when the listing has one (`events_file`), otherwise live from testnet RPC, and the page says which. RPC keeps events for about 7 days. The export file from PR #28 has no transaction hashes yet, so rows from it link the ledger; asked for in PR #28.
- **Who is who:** roles come from the contract's terms (team, outside, backup, resolver, admin, law firm), never from names.

## Run it

```bash
npm install
npm run dev                          # http://localhost:5173
VITE_PRACTICE_KEY_WALLET=1 npm run dev   # adds the practice key wallet, for team-held test wallets
npm run build                        # client, type check, production build (CI runs this)
```

The practice key wallet holds a testnet secret key in the tab's memory only, signs for testnet only, and is built in only when `VITE_PRACTICE_KEY_WALLET=1`. It lets the team, and the automated test, act as the team-held practice backer wallets without a browser extension. Never paste a key that holds real money.

## End-to-end test

`e2e/journey.spec.ts` (Playwright) runs the whole backer route on testnet at 375 px (phone) and 1440 px (laptop):

1. `e2e/listing.sh setup` makes fresh practice listings with team stand-in keys: listing A (target 100, steps 30, 30, 40) and listing B (target 100, never reached), each with deadlines minutes away.
2. Backer 1 on the phone and backer 2 on the laptop connect, add the TUSDC trustline in the app, get practice TUSDC from the team, and deposit (an over-the-target amount is refused first). A third wallet that is not listed sees why it cannot deposit.
3. The team runs the steps by script: funding, step 1 released by the outside stand-in, step 2 disputed and returned through the resolver multisig and credited, step 3 released by the backup stand-in.
4. Both widths follow every step, and read the first practice run's result in its 24-hour wait from the exported events file.
5. Listing B's deadline passes: both backers take their deposits back.
6. Listing A's end date passes: both backers claim the returned step in proportion (17.946 and 11.964 of 29.91).

On every screen it checks: no sideways scroll, no text under 12 px, touch targets at least 44 px (links inside a sentence exempt), and every status chip, notice and step mark carries a mark and a word. Screenshots go to `e2e/screenshots/` with `checks.json`. The test serves a built copy (`vite preview`), because the dev server can reload the page and drop the practice key held in the tab. Last full run: 4 Dec 2026, passed in 26 minutes, 34 screenshots, no check failures.

```bash
npm run test:e2e     # about 35 minutes; needs the Stellar CLI, Rust and network access
```

It is not part of CI: it spends testnet transactions and waits for deadlines on chain.

## Not yet

- The replay listing (rules file with court entries and record links, signers file) does not exist yet; practice steps show "No court entry".
- Getting test USDC from Circle's faucet and the SEP-24 test withdrawal are not on these screens.
- The npm release of `packages/client` is a later sprint item.
- Outside signer names are on hold (signers file, PR #30): the app shows roles and keys as stand-in (practice) until it is merged.
