import { test } from "node:test";
import assert from "node:assert/strict";
import { Keypair } from "@stellar/stellar-sdk";
import { canonical, signersHash, concerns } from "../src/signers.js";

const me = Keypair.random().publicKey();
const other = Keypair.random().publicKey();
const acct = (signers, t = [0, 0, 0]) => ({
  account_id: me,
  thresholds: { low_threshold: t[0], med_threshold: t[1], high_threshold: t[2] },
  signers,
});
const s = (key, weight, type = "ed25519_public_key") => ({ key, weight, type });

test("canonical form is fixed", () => {
  assert.equal(canonical(acct([s(me, 1)])), `kalki-signers-v1\n0\n0\n0\ned25519_public_key ${me} 1\n`);
});

test("order of signers does not matter, zero weights drop out", () => {
  const a = acct([s(me, 1), s(other, 2)], [1, 2, 3]);
  const b = acct([s(other, 2), s(me, 1), s("X", 0)], [1, 2, 3]);
  assert.deepEqual(signersHash(a), signersHash(b));
});

test("an added signer, a changed weight or threshold changes the hash", () => {
  const base = signersHash(acct([s(me, 1)]));
  assert.notDeepEqual(signersHash(acct([s(me, 1), s(other, 1)])), base);
  assert.notDeepEqual(signersHash(acct([s(me, 2)])), base);
  assert.notDeepEqual(signersHash(acct([s(me, 1)], [0, 1, 0])), base);
});

test("a plain account raises no concern", () => {
  assert.deepEqual(concerns(acct([s(me, 1)])), []);
});

test("a second signer, a locked master or odd signer types are flagged", () => {
  assert.ok(concerns(acct([s(me, 1), s(other, 1)])).includes("any one signer can pay"));
  assert.ok(concerns(acct([s(me, 0), s(other, 1)])).includes("master key cannot sign"));
  assert.ok(concerns(acct([s(me, 1), s("T" + "A".repeat(55), 1, "preauth_tx")])).some((c) => c.includes("preauth_tx")));
  assert.deepEqual(concerns(acct([s(me, 1), s(other, 1)], [2, 2, 2])), ["2 signers"]);
});
