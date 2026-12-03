import { test } from "node:test";
import assert from "node:assert/strict";
import { holderId, decisionHash, nonce } from "../src/ids.js";

const secret = Buffer.alloc(32, 9);

test("holder id is stable for one person and differs between people", () => {
  const a = holderId(secret, "person", "vendor-ref-A");
  assert.equal(a.length, 32);
  assert.deepEqual(a, holderId(secret, "person", "vendor-ref-A"));
  assert.deepEqual(a, holderId(secret, "person", "  vendor-ref-A "));
  assert.notDeepEqual(a, holderId(secret, "person", "vendor-ref-B"));
  assert.notDeepEqual(a, holderId(secret, "entity", "vendor-ref-A"));
  assert.notDeepEqual(a, holderId(Buffer.alloc(32, 8), "person", "vendor-ref-A"));
});

test("holder id refuses a short secret or empty reference", () => {
  assert.throws(() => holderId(Buffer.alloc(16), "person", "x"), /secret/);
  assert.throws(() => holderId(secret, "person", " "), /reference/);
  assert.throws(() => holderId(secret, "fund", "x"), /kind/);
});

test("decision hash needs the salt to match", () => {
  const { hash, salt } = decisionHash("decision-0001");
  assert.equal(hash.length, 32);
  assert.deepEqual(decisionHash("decision-0001", salt).hash, hash);
  assert.notDeepEqual(decisionHash("decision-0001").hash, hash);
  assert.notDeepEqual(decisionHash("decision-0002", salt).hash, hash);
});

test("nonces are 32 random bytes", () => {
  assert.equal(nonce().length, 32);
  assert.notDeepEqual(nonce(), nonce());
});
