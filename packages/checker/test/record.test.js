import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Keypair, Networks } from "@stellar/stellar-sdk";
import { payload, sign, verify, networkId, normalise } from "../src/record.js";

const vector = JSON.parse(readFileSync(new URL("../../../contracts/eligibility/testdata/record_vector.json", import.meta.url)));
const checker = Keypair.fromRawEd25519Seed(Buffer.from(vector.seed, "hex"));

test("public key matches the contract's vector", () => {
  assert.equal(Buffer.from(checker.rawPublicKey()).toString("hex"), vector.checker_public);
});

test("network id is sha256 of the passphrase", () => {
  assert.equal(networkId(Networks.TESTNET).toString("hex"), vector.record.network);
});

test("record XDR is byte for byte what the contract builds", () => {
  assert.equal(payload(vector.record).toString("hex"), vector.xdr);
});

test("signature is byte for byte what the contract verifies", () => {
  assert.equal(sign(vector.record, checker).toString("hex"), vector.signature);
  assert.ok(verify(vector.record, Buffer.from(vector.signature, "hex"), vector.checker_public));
});

test("any changed field breaks the signature", () => {
  const sig = Buffer.from(vector.signature, "hex");
  const changes = {
    cap: "10000000001",
    tier: 3,
    expiry: "1807776001",
    backer: Keypair.random().publicKey(),
    holder: "12".repeat(32),
    network: networkId(Networks.PUBLIC).toString("hex"),
  };
  for (const [k, v] of Object.entries(changes)) {
    assert.equal(verify({ ...vector.record, [k]: v }, sig, vector.checker_public), false, k);
  }
});

test("bad records are refused before signing", () => {
  const r = vector.record;
  assert.throws(() => normalise({ ...r, tier: 5 }), /tier/);
  assert.throws(() => normalise({ ...r, tier: 0 }), /tier/);
  assert.throws(() => normalise({ ...r, cap: "0" }), /cap/);
  assert.throws(() => normalise({ ...r, holder: "11" }), /32 bytes/);
  assert.throws(() => normalise({ ...r, expiry: r.issued_at }), /expiry/);
  assert.throws(() => normalise({ ...r, name: "x" }), /unknown field/);
  const { nonce, ...noNonce } = r;
  void nonce;
  assert.throws(() => normalise(noNonce), /missing field nonce/);
});

test("only a signing keypair can sign", () => {
  assert.throws(() => sign(vector.record, Keypair.fromPublicKey(checker.publicKey())), /signing/);
});
