// The signer-set hash written into a record. A contract cannot read a classic account's
// signers, so this is checked off chain by watch.js: any change means revoke.
import { createHash } from "node:crypto";

/**
 * Canonical form, from a Horizon account response:
 *   "kalki-signers-v1\n" low "\n" med "\n" high "\n"
 *   then, for every signer with weight above 0, sorted by key:  type " " key " " weight "\n"
 * The master key is listed by Horizon as a signer like any other, so a master weight of 0
 * (a locked account) drops it from the set.
 */
export function canonical(account) {
  const t = account.thresholds;
  if (!t || !Array.isArray(account.signers)) throw new Error("not a Horizon account");
  const lines = account.signers
    .filter((s) => Number(s.weight) > 0)
    .map((s) => ({ type: String(s.type), key: String(s.key), weight: Number(s.weight) }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
    .map((s) => `${s.type} ${s.key} ${s.weight}\n`);
  return `kalki-signers-v1\n${Number(t.low_threshold)}\n${Number(t.med_threshold)}\n${Number(t.high_threshold)}\n${lines.join("")}`;
}

export function signersHash(account) {
  return createHash("sha256").update(canonical(account)).digest();
}

/**
 * The checker only approves an account whose signers it can name: the backer's own key
 * alone, or a set the backer declared and the checker reviewed. This returns why a set
 * is unusual, or an empty list.
 */
export function concerns(account) {
  const out = [];
  const live = account.signers.filter((s) => Number(s.weight) > 0);
  const master = account.signers.find((s) => s.key === account.account_id);
  if (!master || Number(master.weight) === 0) out.push("master key cannot sign");
  if (live.length > 1) out.push(`${live.length} signers`);
  for (const s of live) if (s.type !== "ed25519_public_key") out.push(`signer of type ${s.type}`);
  const med = Number(account.thresholds.med_threshold);
  const weakest = Math.min(...live.map((s) => Number(s.weight)));
  if (live.length > 1 && weakest >= Math.max(med, 1)) out.push("any one signer can pay");
  return out;
}
