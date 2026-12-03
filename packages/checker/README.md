# checker

The off-chain side of the [eligibility registry](../../docs/ELIGIBILITY.md). **Not part of the sprint**: nothing here runs in phase 0, holds personal data or talks to a vendor.

| File | Does |
|---|---|
| `src/record.js` | builds a record exactly as `contracts/eligibility` encodes it and signs it with the checker key; proven byte for byte against `contracts/eligibility/testdata/record_vector.json`, which the contract's own `vector` test also checks |
| `src/ids.js` | holder id (HMAC under a secret the checker keeps, over the vendor's reference), salted decision hash, nonce |
| `src/signers.js` | the signer-set hash put in a record, and the checks that refuse unusual signer sets at approval |
| `src/watch.js` | reads each approved account from Horizon and reports any whose signers or thresholds changed, or that was merged away. It only reports: revoking needs the revoker key, which this never holds |

```
npm ci
npm test
node src/watch.js approvals.json --horizon https://horizon-testnet.stellar.org
```

Keys: the checker secret lives in a hardware device in any real use. Tests use a public seed of `07` bytes that must never hold anything.
