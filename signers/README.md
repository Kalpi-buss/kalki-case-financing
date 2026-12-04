# Signers

Names, roles and public keys of everyone who signs for a case, published at a tagged commit (SOW: "case number and all signers' public keys published", Week 1). Names are not on chain; this file is where the app and the evidence pack read them.

- **File:** `signers/signers.json`. **Tag:** `signers-v<n>`, made by the team on the commit that adds the keys. A replacement outside person (named by 18 December if needed) gets a new tag; the old tag stays.
- **Only public keys.** No secret key, seed phrase, email address, phone number or other personal data goes here.
- **Written yes to be named.** Each outside person confirms in writing, before their name appears in the app or the evidence pack: their signing days, their public key, that they sign refunds only to the case funding contract (including any final sweep), and that they agree to be named. The confirmation itself stays with the owner; this file records only its date, in `named_consent_date`. Until that date is filled in, the app shows the role ("Outside signer") and the key, not the name.
- **Independence.** Outside people are not employed or paid by, or invested in, Kalki, are not the Chapter Lead or a chapter member, and are not related to the team (SOW Deliverable 1). `independence_confirmed_date` records when they confirmed it.
- **Multisig weights** are those in DESIGN.md: outside keys 2, team keys 1, every threshold 3, master key 0, on both the resolver and the admin multisig.

See [signers.template.json](signers.template.json): the shape, with every key and date still to be filled in by the team. It is not the published file.
