# Eligibility registry: who may put money in

**Not part of the sprint.** Later-phase work for a testnet rehearsal after 30 December 2026. It is not billed to the Instawards award, not logged in `HOURS.md`, not deployed, and the case funding contract does not call it. In the sprint the approved backer addresses are fixed at listing and held by the team, with no personal data anywhere. Planning, not legal advice: counsel decides who may take part.

Code: [`contracts/eligibility`](../contracts/eligibility) (soroban-sdk 29.0.1, 47 tests) and [`packages/checker`](../packages/checker) (the off-chain signer and signer watcher, 22 tests).

## What it does

1. People and businesses are checked off chain: identity, owners, sanctions, wallet screening, where they live, the participation rule counsel chooses, source of funds above a threshold.
2. A checker key signs a short record for one wallet: network, this registry, the wallet, an opaque holder id (a keyed hash for one person or entity), tier, cap, a hash of the account's signers, issue and expiry times, a nonce, and a salted hash of the checker's decision. No name, document, country or birth date.
3. The backer submits the record from that same wallet (`register`). The registry checks the signature, the network and registry, the dates, the cap, the wallet type, the nonce, and the revoked and held lists, then stores an approval.
4. A later contract that takes deposits asks the registry to `consume` an amount before it accepts a deposit. The registry checks the approval is live and not revoked or held, and that neither the wallet's cap nor the holder's cap is passed.
5. Refunds and claims never need a current approval. A deposit contract checks only `is_held` on payouts, which is true only under a sanctions hold set by the admin.
6. Admin changes that loosen anything wait 48 hours in public (`propose`, then `execute`) and the revoker can cancel them; changes that only make it stricter are immediate.

## Roles

| Role | Holds | Can | Cannot |
|---|---|---|---|
| Admin | the admin multisig (outside key needed, as in DESIGN.md) | at once: revoke, hold, stop the checker key, remove a deposit contract. After a 48-hour public delay: a new checker key, new limits or wallet code, a new deposit contract, the revoker, releasing a hold, undoing a revocation, a new admin (who must also sign) | approve a wallet without a checker signature; shorten the delay (it is fixed in code) |
| Revoker | an operations account | revoke a wallet or a holder at once; cancel any pending admin change except its own replacement | undo a revocation, approve, hold, block its own replacement |
| Checker key | an ed25519 key in a hardware device, apart from team keys | sign records | move money, change limits, approve longer than `max_ttl`, above `person_cap`, or more than `daily_new` new wallets a day |
| Deposit contract | its own address, accepted by the admin | consume an approved wallet's allowance | consume for a wallet that is not approved |

## Can anyone get around it?

No design stops every route. These are closed in code and each has a test:

| Attempt | What stops it |
|---|---|
| Forge or edit a record (raise the cap, change the wallet) | ed25519 signature over the whole record |
| Use someone else's record | `backer.require_auth()`: only that wallet can submit it |
| Replay a record on another network or registry | network id and registry address are inside the signed record |
| Reuse a record | nonce used once |
| Stolen checker key issues long approvals | `max_ttl` on chain (default 90 days, the life of a 506(c) letter) |
| Stolen checker key issues huge caps | `person_cap` per record and per holder across all wallets |
| Stolen checker key approves many wallets | `daily_new` new wallets per 24 hours |
| Move an approved wallet to another person | a wallet stays with its first holder |
| A contract wallet whose own code lets anyone sign | only classic accounts, or contract wallets whose code hash the admin accepted |
| An asset contract posing as a backer | refused |
| An unknown contract draining allowances | only accepted deposit contracts, which must sign |
| A revoked person's other wallets | revoking a holder covers every wallet and every new record for it |
| Anyone revoking, or the revoker undoing a revocation | role checks; only the admin undoes |
| The admin quietly swaps the checker key, raises limits, adds a deposit contract, releases a hold or hands over control | every such change waits 48 hours as a public pending event and can be cancelled by the revoker; a proposal not used within 14 days after that lapses |
| The revoker blocks admin changes forever | it cannot cancel its own replacement. It can still cancel other changes, which stalls the admin by 48 hours a round; the admin recovers by replacing the revoker first (a change the revoker cannot cancel), then proposing again |
| A stolen checker key while a new key waits 48 hours | `stop_checker` stops it at once; existing approvals are untouched |

These are **not** closed by code, and need people, process and the law:

| Gap | Why code cannot close it | Control |
|---|---|---|
| An insider or a stolen checker key invents new people (fresh holder ids) | the chain cannot know a holder id is real | the limits above bound the damage; every record carries a decision hash, and an outside reviewer matches each approved wallet to a check result every quarter; approvals are public events |
| Adding a stranger as a signer on an approved classic account | a contract cannot read an account's signers | `packages/checker/src/watch.js` compares the signer set with the hash in the record and reports the wallet for revoking; tried on testnet 4 Dec 2026 (an added signer was flagged on the next read). A window remains between the change and the revoke, as long as the watch interval |
| Handing over the whole secret key | indistinguishable from the owner | payouts only to the depositing address, written terms, wallet screening of where deposits come from |
| A straw backer (a clean person deposits for a blocked one) | the money and wallet look clean | beneficial-owner statement, source of funds above a threshold, chain analytics |
| A deepfake passes the identity check | vendor side | vendor liveness checks; accreditation needs third-party evidence |
| The admin multisig and the revoker acting together | the two roles together are trusted by design | 48 hours of public notice before any loosening change, so backers and outside people can see it coming; hold the revoker and admin keys with different people |
| Phishing for a SEP-10 signature | off chain | SEP-10 challenges name the home domain; backers told never to share a secret key |

## Signer and record agree byte for byte

`contracts/eligibility/testdata/record_vector.json` holds one fixed record, its XDR and its signature under a public test seed. The contract's `vector` test checks the contract encodes that record to exactly those bytes and accepts that signature; `packages/checker` checks the off-chain signer produces the same bytes and signature. If either side changes how a record is encoded, CI fails on that side. Regenerate only on purpose: `UPDATE_VECTOR=1 cargo test -p eligibility vector`.

At approval the checker also refuses accounts whose signers it cannot name (`concerns` in `signers.js`): a second signer, a master key that cannot sign, a pre-authorised transaction or hash signer.

## Next steps

- The checker service around these pieces, using a vendor's test mode and made-up identities only.
- Watch interval and who acts on a report (the revoker), written as a runbook.
- An outside audit before any real money.
