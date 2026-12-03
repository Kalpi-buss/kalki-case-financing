# Sprint plan, 4 to 30 December 2026

How the Instawards sprint reaches Stellar testnet against the SOW's weekly plan. It changes no promise in the SOW; it only orders the work. Hours are the SOW's (328 in all, 164 each), logged daily in [HOURS.md](../HOURS.md).

## Who does what

| | Pranav (164 h) | Ashutosh (164 h) |
|---|---|---|
| Deliverable 1, step escrow (48 h) | Set-up script for roles and both multisigs 14, refund path 12, admin multisig 6, escrow tests and key-loss drill 16 | |
| Deliverable 2, case funding contract (132 h) | Listing and deposits 30, escrow funding 10, result, repayment and solvency 28, storage, events and pause 12, deploy script 6 | Contract tests 38 (written with each pull request, against the real escrow WASM), threat controls and plans 8 |
| Deliverable 3, court-entry approval (88 h) | Court reference 4, full replay 10 | Rules file 14, check tool and signing guide 22, replay loader 16, event export script 12, full replay 10 |
| Deliverable 4, app and withdrawal (60 h) | Test withdrawal 8, npm client 8 | Wallet set-up 8, case pages 18, follow page 14, developer guide 4 |

## Fixed dates (from the SOW)

| Date | What must be true |
|---|---|
| 4 Dec | Bhawna Singh and Priyajeet confirm signing days in writing and publish their public keys |
| 7 Dec | Week 1: escrow live on testnet under outside-key control; 15+ tests green; case number and all signers' public keys published |
| 15 Dec | Week 2: deposit, release, refund, repayment and withdrawal links on the practice deployment; 25+ tests green; outside signing rehearsed |
| 17 Dec | Contract finished |
| 18 Dec | Replacement outside person named, if one is needed, before the replay escrow is funded |
| 19 Dec | Check tool and replay loader finished |
| 20 to 21 Dec | Outside-signed replay (22 and 23 Dec in reserve; backup signs by 23 Dec at the latest) |
| 30 Dec | Week 4: live app, withdrawal link, npm link, documents, demo video, evidence pack |

## Day by day

P = Pranav, A = Ashutosh. "Gate" lines are checked at the end of the day.

| Day | P | A | Gate |
|---|---|---|---|
| Thu 4 | Escrow set-up script: both multisig accounts (master weight 0, outside keys 2, team keys 1, thresholds 3), stand-in keys until the outside keys arrive | Lock the replay case and backup case from the shortlist; rules file layout (JSON); test helpers for the contract | Outside people's written confirmations and public keys in |
| Fri 5 | Contract PR 1 (storage and listing) | PR 1 tests; rules file draft for the locked case | Keys published in the repository |
| Sat 6 | Contract PR 2 (deposits and full refunds); deploy the escrow on testnet with the outside keys on both multisigs | PR 2 tests | |
| Sun 7 | Escrow tests (2 of 3, 1 approval refused, team-only release refused, backup release, no double payment, early dispute freezes a step); save every transaction | Rules file in a pull request; check tool layout | **Week 1 output** |
| Mon 8 | Contract PR 3 (escrow funding, from the spike's pattern) | PR 3 tests against the real escrow WASM | |
| Tue 9 | Refund path script (dispute, resolve to the contract); contract PR 4 (refund crediting) | PR 4 tests; signing guide draft (Stellar CLI first, Freighter second) | |
| Wed 10 | Contract PR 5 (result and 24-hour wait) | PR 5 tests; replay loader from CourtListener RECAP | |
| Thu 11 | First test withdrawal, SEP-10 and SEP-24 on Stellar's test anchor, 1 to 10 test USDC; save the transactions | Loader; check tool refusal 1 (a party's own filing) | |
| Fri 12 | Contract PR 6 (repayment and claims) | PR 6 tests | |
| Sat 13 | Contract PR 7 (pause); practice deployment with team stand-in keys | PR 7 tests; check tool refusals 2 and 3 (entry changed between two reads, reused entry) | |
| Sun 14 | Practice run: deposit, funding, release, refund, recovery, claim, all saved | Signing rehearsal with both outside people, from the guide | Outside signing rehearsed |
| Mon 15 | Admin multisig tests (team-only milestone change refused; saved errors) | Event export script start | **Week 2 output** |
| Tue 16 | Contract PR 8 (solvency, storage life, events) and deploy script | PR 8 tests; loader writes the court reference | |
| Wed 17 | Fixes from the final test pass; deploy script dry run | Threat table in DESIGN.md (one test or control per threat); key, recovery and mainnet plans; final test pass | **Contract finished, 40+ tests green** |
| Thu 18 | Final contract deployed after the tests pass; listing terms fixed; replay escrow created | Rules file published at its tagged commit before listing | Replacement outside person named, if needed |
| Fri 19 | Three test backer wallets deposit (under 100 test USDC); contract funds the escrow in one call | Check tool and loader finished; court references written for the first steps | **Check tool and loader finished** |
| Sat 20 | Replay day 1: outside signers check each entry with the check tool, approve and release, step by step | Run the loader and evidence table as it happens | Outside-signed replay, day 1 |
| Sun 21 | Replay day 2: result approved (2 of 3, one outside key), 24-hour wait starts; key-loss drill (the named backup releases a step) | Evidence table; save every transaction | Outside-signed replay, day 2 |
| Mon 22 | Reserve. Result final after 24 hours; recovery paid in (no more than the deposits); each backer claims; solvency call | Event export script finished | |
| Tue 23 | Reserve. Last day for outside signing, backup by 23 Dec at the latest | Wallet set-up screen | **Week 3 output** |
| Wed 24 | Re-run the withdrawal for the replayed case | Case pages (deposit, claim) | |
| Thu 25 | Evidence table in README | Case pages | |
| Fri 26 | npm client build from the deployed contract | Follow page (reads the exported events; links each entry, approval and release) | |
| Sat 27 | Publish the npm client | Follow page; developer guide | |
| Sun 28 | Practice listing, labelled as practice, for the demo | Screens checked at phone and laptop widths; screenshots | |
| Mon 29 | Demo video (3 to 5 minutes): connect, trustline, deposit, follow, claim | Documents | |
| Tue 30 | Evidence pack complete | Evidence pack complete | **Week 4 output** |

## Case funding contract: pull requests

Each pull request carries its own tests, written by Ashutosh while Pranav writes the code. Test counts are a floor.

| PR | What it adds | Tests (from the SOW's adversarial list and DESIGN.md) |
|---|---|---|
| 1. Storage and listing | Constructor with the listing terms, fixed once: token, target, deadline to reach it, end date, approved backers, backers' part of a recovery, signers and the named backup, cap, fee. Admin and pauser roles with `require_auth`. No setter, no upgrade function | Listing twice refused; a cap above 10,000 test USDC refused; a fee other than 0 refused; listing without the admin's signature refused; terms read back unchanged (5) |
| 2. Deposits and refunds | `deposit` by an approved backer before the deadline, adding to a running total; full refund if the target is missed | Deposit over the cap refused; deposit by an address not approved refused; deposit after the deadline refused; refund before the deadline refused; refund when the target was reached refused; double refund refused; a stray transfer to the contract never credited (7) |
| 3. Escrow funding | One call after the target is reached, using `authorize_as_current_contract` for the token transfer and passing `expected_escrow`, as in `spike/src/lib.rs` | Funding before the target refused; funding by a non-signer refused; funding against changed escrow terms refused; second funding refused; refund after funding refused (5) |
| 4. Refund crediting | Record a refund for one step: read `get_escrow`, check the step is resolved and not released, credit the smaller of the step less 0.3% and the uncounted balance rise; the final sweep once, capped at the unreleased, unresolved balance | Matched refund credited to the base unit; a step recorded twice refused; an unresolved step refused; a released step refused; a transfer matching no step never credited; sweep recorded twice refused (6) |
| 5. Result and 24-hour wait | Won, Settled or Lost: 2 of 3 approvals, one from an outside key; final 24 hours later, checked on each call with no keeper; the outside signer or backup can cancel inside the wait | One approval not enough; two team approvals refused; result recorded twice refused; result used before 24 hours refused (paid early); cancel by an outside key works; cancel by a team key refused; cancel after the wait refused (7) |
| 6. Repayment and claims | The law firm pays in the backers' part of a recovery; each backer claims their own share in proportion, repaid first; later pay-ins shared the same way until the backers' part is paid; on a loss or a missed end date backers claim what is left | Double claim refused; claim after a refund refused; claim before the result is final refused; claim by a non-backer refused; two pay-ins shared in proportion; rounding never pays out more than is held; pay-in above the backers' part refused; a recovery larger than the deposits paid correctly (unit test only) (8) |
| 7. Pause | Admin multisig sets a pause that lapses 14 days later, checked on each call; it never blocks refunds or claims | Pause blocks deposits and funding; refunds and claims still work while paused; pause lapses after 14 days; pause by a non-admin refused; unpause by the admin (5) |
| 8. Solvency, storage life, events, deploy | Read-only solvency call (held, owed, money still in the escrow on its own line); public storage extension; one event per action; deploy script | Solvency holds after every step of a full run; storage extended on each write and by the public call; each action emits its event (3) |

That is 46 contract tests, plus the existing skeleton test and the escrow tests in Deliverable 1: 15+ by 7 December needs PRs 1 and 2 and the first escrow tests; 25+ by 15 December needs PRs 3 to 6; 40+ by 17 December needs all eight.

## Funding the escrow after the target is reached

`fund_escrow` is called by hand: no keeper runs it. Once deposits reach the target, a team signer calls it **within 24 hours**; if neither team signer has, the outside signer or the named backup may call it, since the contract accepts any of the four signers. The rules file states the same limit (`funding_window_hours: 24`) and the case page shows it. If the escrow is never funded, deposits stay in the case funding contract and every backer takes back their full deposit after the end date (`refund`); nothing is lost by a late call, only time. In the replay, deposits and funding are on 19 December (see the day plan).

## If time runs short

Nothing promised in the SOW is cut. These are cut first, in this order, because the SOW does not promise them:

1. Any styling beyond what the three screens need at phone and laptop widths.
2. A live chain read on the follow page: it reads the exported event file instead.
3. Freighter signing for outside signers: the Stellar CLI with the signing guide is enough under the SOW.
4. Extra tests beyond 40 and extra documents beyond DESIGN.md, the signing guide and the developer guide.
5. Use of the 22 and 23 December reserve days for anything other than the replay.

## Checks for later phases (not built in this sprint)

- Whether the escrow accepts more than one funding call. Its WASM keeps a running `funded_total`, which suggests it does; confirm with a local test against `spike/wasm/` before relying on it.
- Whether a contract address can be an approved backer of the case funding contract. The design allows any `Address`; confirm with a test once PR 2 lands.
