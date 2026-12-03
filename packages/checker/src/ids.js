// Opaque values that go into a record. None of them can be turned back into a person.
import { createHmac, createHash, randomBytes } from "node:crypto";

const KINDS = ["person", "entity"];

/**
 * Holder id: HMAC-SHA256 under a secret the checker service keeps, over the vendor's
 * reference for one checked person or entity. The same person always gets the same id,
 * so one cap covers all their wallets; without the secret the id says nothing.
 */
export function holderId(secret, kind, vendorRef) {
  if (!Buffer.isBuffer(secret) || secret.length < 32) throw new Error("holder secret must be at least 32 bytes");
  if (!KINDS.includes(kind)) throw new Error("kind must be person or entity");
  if (typeof vendorRef !== "string" || vendorRef.trim() === "") throw new Error("vendor reference required");
  return createHmac("sha256", secret).update(`kalki-holder-v1\n${kind}\n${vendorRef.trim()}`).digest();
}

/**
 * Decision hash: sha256 over a fresh salt and the checker's decision id. The salt and id
 * stay in the checker's records, so an outside reviewer can match each approval on chain
 * to one decision, and nobody else can.
 */
export function decisionHash(decisionId, salt = randomBytes(32)) {
  if (typeof decisionId !== "string" || decisionId === "") throw new Error("decision id required");
  if (!Buffer.isBuffer(salt) || salt.length !== 32) throw new Error("salt must be 32 bytes");
  const hash = createHash("sha256").update("kalki-decision-v1\n").update(salt).update(decisionId).digest();
  return { hash, salt };
}

/** A nonce for one record. */
export function nonce() {
  return randomBytes(32);
}
