# Refusals on the practice deployment

| Attempt | Error |
|---|---|
| Team-only release of step 0 (team 1 is not a release signer) | Error(Contract, #2) |
| Resolver multisig signed by two team keys (weight 2 of 3) | TxBadAuth |
| Pay-in before the result is final | Error(Contract, #25) |
| Backer 1 claims twice | Error(Contract, #9) |
