# Practice deployment (4 December 2026)

A practice run of the whole flow on Stellar testnet, with **team stand-in keys for both outside people** and a test token (TUSDC) issued for it. It ran an earlier build of the contract, before three review fixes (escrow roles checked before funding, the pause cooldown, `extend` renewing every record); the script now passes the resolver multisig as a listing term, so a re-run deploys the current build. It is practice, not the replay: in the replay the outside people sign with their own keys. Labelled as practice in the escrow's own title and description.

| What | Address |
|---|---|
| Case funding contract | [`CCPP5NLT2MSJVOSS7HDB4TVICAEJKXP4DXGSNNO3CSHA7SG5JAX5WMSC`](https://stellar.expert/explorer/testnet/contract/CCPP5NLT2MSJVOSS7HDB4TVICAEJKXP4DXGSNNO3CSHA7SG5JAX5WMSC) |
| Trustless Work escrow (pinned WASM) | [`CCMRFVMWJPEVXZQ55APUVH6DSJV6552SFIQTYCKRWNYCSANXNDACA775`](https://stellar.expert/explorer/testnet/contract/CCMRFVMWJPEVXZQ55APUVH6DSJV6552SFIQTYCKRWNYCSANXNDACA775) |
| Resolver multisig | [`GAMJQ7VNYXVUROC5ZNNLV7ANXLQLM3CGUG46SS3ME42YFZZ7V5NRP5YH`](https://stellar.expert/explorer/testnet/account/GAMJQ7VNYXVUROC5ZNNLV7ANXLQLM3CGUG46SS3ME42YFZZ7V5NRP5YH) |
| Admin multisig (also the pauser) | [`GCUXFCABGRQAJGD3NYUEFRGXT3EKOTD3I5LXFEWO3T5XDCH2L65NJEFD`](https://stellar.expert/explorer/testnet/account/GCUXFCABGRQAJGD3NYUEFRGXT3EKOTD3I5LXFEWO3T5XDCH2L65NJEFD) |
| TUSDC token contract | [`CC4OCTIXLS7LWZHHDALGU2VFSRYSNHFBXN3HDAG3MFZDKW5H6RTMVTCN`](https://stellar.expert/explorer/testnet/contract/CC4OCTIXLS7LWZHHDALGU2VFSRYSNHFBXN3HDAG3MFZDKW5H6RTMVTCN) |

Both multisigs: master key weight 0, outside stand-in keys weight 2, team keys weight 1, every threshold 3.

What it shows, in chain order ([transactions.md](transactions.md), [refusals.md](refusals.md), every contract event with its transaction in [events.json](events.json)):

1. Three backers deposit 50, 30 and 20; the case contract funds the escrow with 100 in one call.
2. Step 0 (30): two team approvals; a team key's release is refused by the escrow; the outside signer releases it.
3. Step 1 (30): disputed; the resolver multisig signed by two team keys is refused (`TxBadAuth`); signed by the outside key and a team key it refunds the step to the case contract, which credits 29.91.
4. Step 2 (40): approved, released by the named backup.
5. Result Won: a pay-in before it is final is refused; team 1 and the outside signer approve and the 24-hour wait starts. Final at 2026-12-04 18:57 UTC.
6. After the wait (run 4 December 21:40 UTC): the law firm pays in 40, so 69.91 is owed to backers (29.91 credited + 40 recovery). Each claim is (credited + recovery) x deposit / total: backer 1 gets 34.955, backer 2 20.973, backer 3 13.982, 69.91 in all. A second claim by backer 1 is refused (`Error(Contract, #9)`, nothing owed). Solvency after: held 0, owed 0, solvent ([solvency_after_payout.json](solvency_after_payout.json)).

Re-run from scratch: `scripts/practice.sh setup && scripts/practice.sh run`, then `payout` 24 hours later. Needs Rust, the Stellar CLI and network access; keys go to the CLI's own store under the `kp-` prefix.
