// Builds and signs an eligibility record exactly as contracts/eligibility verifies it:
// the record is a Soroban contracttype struct, which encodes as an ScVal map with its
// keys in alphabetical order; the checker key signs the XDR of that map with ed25519.
import { Address, Keypair, Networks, StrKey, hash, xdr, nativeToScVal } from "@stellar/stellar-sdk";

const BYTES32 = ["network", "holder", "signers", "nonce", "decision"];
const U64 = ["issued_at", "expiry"];
const FIELDS = ["backer", "cap", "decision", "expiry", "holder", "issued_at", "network", "nonce", "registry", "signers", "tier"];
const MAX_CAP = (1n << 127n) - 1n;

function hex32(name, v) {
  const b = Buffer.isBuffer(v) ? v : Buffer.from(String(v), "hex");
  if (b.length !== 32) throw new Error(`${name} must be 32 bytes`);
  return b;
}

function u64(name, v) {
  const n = BigInt(v);
  if (n < 0n || n >= 1n << 64n) throw new Error(`${name} out of range`);
  return n;
}

/** Network id as the contract sees it: sha256 of the passphrase. */
export function networkId(passphrase = Networks.TESTNET) {
  return Buffer.from(hash(Buffer.from(passphrase)));
}

/** Check a plain record object and return it with normalised types. */
export function normalise(r) {
  for (const k of Object.keys(r)) if (!FIELDS.includes(k)) throw new Error(`unknown field ${k}`);
  for (const k of FIELDS) if (r[k] === undefined) throw new Error(`missing field ${k}`);
  const tier = Number(r.tier);
  if (!Number.isInteger(tier) || tier < 1 || tier > 4) throw new Error("tier must be 1 to 4");
  const cap = BigInt(r.cap);
  if (cap <= 0n || cap > MAX_CAP) throw new Error("cap must be above 0");
  const out = { tier, cap, registry: Address.fromString(r.registry).toString(), backer: Address.fromString(r.backer).toString() };
  if (!out.backer.startsWith("G") && !out.backer.startsWith("C")) throw new Error("backer must be an account or contract");
  for (const k of BYTES32) out[k] = hex32(k, r[k]);
  for (const k of U64) out[k] = u64(k, r[k]);
  if (out.expiry <= out.issued_at) throw new Error("expiry must be after issued_at");
  return out;
}

/** The ScVal map the contract builds for a Record. */
export function toScVal(record) {
  const r = normalise(record);
  const val = {
    backer: Address.fromString(r.backer).toScVal(),
    cap: nativeToScVal(r.cap, { type: "i128" }),
    decision: xdr.ScVal.scvBytes(r.decision),
    expiry: nativeToScVal(r.expiry, { type: "u64" }),
    holder: xdr.ScVal.scvBytes(r.holder),
    issued_at: nativeToScVal(r.issued_at, { type: "u64" }),
    network: xdr.ScVal.scvBytes(r.network),
    nonce: xdr.ScVal.scvBytes(r.nonce),
    registry: Address.fromString(r.registry).toScVal(),
    signers: xdr.ScVal.scvBytes(r.signers),
    tier: xdr.ScVal.scvU32(r.tier),
  };
  // Keys sorted by their bytes, as the host requires for a map.
  const entries = Object.keys(val)
    .sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)))
    .map((k) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k), val: val[k] }));
  return xdr.ScVal.scvMap(entries);
}

/** The bytes the checker signs. */
export function payload(record) {
  return Buffer.from(toScVal(record).toXDR());
}

/** Sign a record. `checker` is a Keypair holding the checker secret. Returns 64 bytes. */
export function sign(record, checker) {
  if (!(checker instanceof Keypair) || !checker.canSign()) throw new Error("checker must be a signing Keypair");
  return Buffer.from(checker.sign(payload(record)));
}

/** Verify a signature the way the contract does. `checkerPublic` is 32 bytes or hex. */
export function verify(record, signature, checkerPublic) {
  const raw = Buffer.isBuffer(checkerPublic) ? checkerPublic : Buffer.from(checkerPublic, "hex");
  if (raw.length !== 32) throw new Error("checker public key must be 32 bytes");
  return Keypair.fromPublicKey(StrKey.encodeEd25519PublicKey(raw)).verify(payload(record), Buffer.from(signature));
}
