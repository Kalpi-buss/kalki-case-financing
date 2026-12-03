# case_funding: TypeScript client

TypeScript client for the case funding contract (`contracts/case_funding`), generated with the Stellar CLI from a practice deployment on testnet. The web app in `src/` uses it to send deposits, refunds and claims; it passes each listing's own contract address, so one client serves every listing built from the same contract code.

Regenerate after a contract change (testnet only):

```bash
stellar contract bindings typescript --network testnet --contract-id <case contract> --output-dir packages/client --overwrite
```

then put back this README and the `name`, `version` and pinned `@stellar/stellar-sdk` in `package.json`. Generated from `CAKFRTMNDMEGDWGEKNCM6XGPP4Y6NMWAGKHGAJGHEMMJUGE5M52DMSC2` (practice listing A, the current build of `contracts/case_funding`). Publishing to npm is a later sprint item.
