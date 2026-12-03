// Signer watcher. For every approved classic account, read its signers from Horizon and
// compare their hash with the one in the approval. It only reports: revoking is the
// revoker's call, made with the revoker key, which this program never holds.
//
//   node src/watch.js approvals.json [--horizon https://horizon-testnet.stellar.org]
//
// approvals.json: [{ "backer": "G...", "signers": "<64 hex>" }, ...]
// Exit code 0 if every account is unchanged, 1 if any should be revoked, 2 on a read error.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { StrKey } from "@stellar/stellar-sdk";
import { signersHash } from "./signers.js";

export const TESTNET = "https://horizon-testnet.stellar.org";

/** Check one approval. `fetchFn` is injectable for tests. */
export async function checkOne(approval, { horizon = TESTNET, fetchFn = fetch } = {}) {
  const { backer, signers } = approval;
  if (StrKey.isValidContract(backer)) return { backer, status: "skipped", reason: "contract wallet: governed by its accepted code" };
  if (!StrKey.isValidEd25519PublicKey(backer)) return { backer, status: "error", reason: "not an account address" };
  let res;
  try {
    res = await fetchFn(`${horizon.replace(/\/$/, "")}/accounts/${backer}`);
  } catch (e) {
    return { backer, status: "error", reason: `read failed: ${e.message}` };
  }
  if (res.status === 404) return { backer, status: "revoke", reason: "account no longer exists (merged)" };
  if (!res.ok) return { backer, status: "error", reason: `Horizon ${res.status}` };
  const account = await res.json();
  const now = signersHash(account).toString("hex");
  if (now !== String(signers).toLowerCase()) return { backer, status: "revoke", reason: "signers or thresholds changed", now };
  return { backer, status: "ok" };
}

/** Check every approval, a few at a time to stay inside Horizon's rate limit. */
export async function checkAll(approvals, opts = {}) {
  const { concurrency = 4 } = opts;
  const out = new Array(approvals.length);
  let next = 0;
  async function worker() {
    while (next < approvals.length) {
      const i = next++;
      out[i] = await checkOne(approvals[i], opts);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, approvals.length) }, worker));
  return out;
}

export function exitCode(results) {
  if (results.some((r) => r.status === "revoke")) return 1;
  if (results.some((r) => r.status === "error")) return 2;
  return 0;
}

async function main(argv) {
  const file = argv.find((a) => !a.startsWith("--"));
  if (!file) {
    console.error("usage: node src/watch.js approvals.json [--horizon URL]");
    process.exit(2);
  }
  const i = argv.indexOf("--horizon");
  const horizon = i >= 0 ? argv[i + 1] : TESTNET;
  const approvals = JSON.parse(readFileSync(file, "utf8"));
  const results = await checkAll(approvals, { horizon });
  for (const r of results) console.log(JSON.stringify(r));
  process.exit(exitCode(results));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main(process.argv.slice(2));
