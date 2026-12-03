import { test } from "node:test";
import assert from "node:assert/strict";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { signersHash } from "../src/signers.js";
import { checkOne, checkAll, exitCode } from "../src/watch.js";

const me = Keypair.random().publicKey();
const other = Keypair.random().publicKey();
const account = (signers) => ({
  account_id: me,
  thresholds: { low_threshold: 0, med_threshold: 0, high_threshold: 0 },
  signers: signers.map(([key, weight]) => ({ key, weight, type: "ed25519_public_key" })),
});
const approved = signersHash(account([[me, 1]])).toString("hex");
const respond = (status, body) => async () => ({ status, ok: status < 300, json: async () => body });

test("unchanged account is ok", async () => {
  const r = await checkOne({ backer: me, signers: approved }, { fetchFn: respond(200, account([[me, 1]])) });
  assert.equal(r.status, "ok");
});

test("an added signer means revoke", async () => {
  const r = await checkOne({ backer: me, signers: approved }, { fetchFn: respond(200, account([[me, 1], [other, 1]])) });
  assert.equal(r.status, "revoke");
});

test("a merged account means revoke", async () => {
  const r = await checkOne({ backer: me, signers: approved }, { fetchFn: respond(404, {}) });
  assert.equal(r.status, "revoke");
});

test("a read error is reported, never treated as ok", async () => {
  const r = await checkOne({ backer: me, signers: approved }, { fetchFn: respond(503, {}) });
  assert.equal(r.status, "error");
  const t = await checkOne({ backer: me, signers: approved }, { fetchFn: async () => { throw new Error("offline"); } });
  assert.equal(t.status, "error");
});

test("contract wallets are skipped, junk addresses are errors", async () => {
  const c = StrKey.encodeContract(Buffer.alloc(32, 1));
  assert.equal((await checkOne({ backer: c, signers: approved }, { fetchFn: respond(200, {}) })).status, "skipped");
  assert.equal((await checkOne({ backer: "nope", signers: approved }, { fetchFn: respond(200, {}) })).status, "error");
});

test("the exit code puts revoke first", async () => {
  const fetchFn = async (url) => (url.endsWith(me) ? respond(200, account([[me, 1], [other, 1]]))() : respond(503, {})());
  const results = await checkAll([{ backer: me, signers: approved }, { backer: other, signers: approved }], { fetchFn });
  assert.deepEqual(results.map((r) => r.status), ["revoke", "error"]);
  assert.equal(exitCode(results), 1);
  assert.equal(exitCode([{ status: "ok" }, { status: "skipped" }]), 0);
  assert.equal(exitCode([{ status: "ok" }, { status: "error" }]), 2);
});
