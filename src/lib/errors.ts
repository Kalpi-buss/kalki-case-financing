// Contract refusals in plain words. The app shows these, never the number alone.
// Codes follow contracts/case_funding/src/types.rs (Error).
const CASE_ERRORS: Record<number, string> = {
  1: "A listing term is out of range.",
  2: "The cap is above 10,000 test USDC.",
  3: "The platform fee must be 0 in this sprint.",
  4: "This wallet is not on this case's backer list. Only the wallets fixed when the case was listed can deposit.",
  5: "Enter an amount above zero.",
  6: "Deposits are closed: the deadline has passed or the case is already funded.",
  7: "That would take the total above the target. Enter the room left or less.",
  8: "Refunds open only if the target is missed by its deadline, or the case never starts by its end date.",
  9: "Nothing to pay this wallet now.",
  10: "Only the two team signers, the outside signer or the backup may do this.",
  11: "The escrow cannot be funded now.",
  12: "The escrow does not match the listing.",
  13: "The money has not moved into the step escrow yet.",
  14: "The escrow has no step with this number.",
  15: "This step has not been returned by the dispute resolver.",
  16: "This step was released to the law firm, so nothing came back.",
  17: "This was already recorded.",
  18: "No uncounted money to credit.",
  19: "This signer already approved the result.",
  20: "A different result is already being approved.",
  21: "The result already has its approvals.",
  22: "No result is being approved.",
  23: "Only the outside signer or the backup may cancel a result.",
  24: "The 24-hour wait is over; the result is final.",
  25: "No final result yet.",
  26: "The case was lost: there is no recovery to pay in.",
  27: "That would take the recovery above the backers' part.",
  28: "Claims open when the result is final, or once the end date has passed.",
  29: "New deposits are paused. Refunds and claims still work.",
  30: "Only the admin multisig may do this.",
  31: "A new pause must wait 14 days after the last one ended.",
};

/** Plain words for anything a wallet, the network or the contract refused. */
export function plainError(e: unknown): string {
  const raw = e instanceof Error ? e.message : typeof e === "string" ? e : JSON.stringify(e);
  const m = raw.match(/Error\(Contract, #(\d+)\)/);
  if (m) return CASE_ERRORS[Number(m[1])] ?? `The contract refused this (error ${m[1]}).`;
  if (/reject|denied|declin|cancel|closed/i.test(raw)) return "You closed the request in your wallet. Nothing was sent.";
  if (/trustline|op_no_trust|no trust/i.test(raw)) return "Your wallet cannot hold this test token yet. Add it on the set-up page first.";
  if (/balance|underfunded|insufficient/i.test(raw)) return "Your wallet does not hold enough test tokens or test XLM for this.";
  if (/Failed to fetch|NetworkError|timeout/i.test(raw)) return "Cannot reach the Stellar test network. Nothing was sent. Try again in a minute.";
  return `It did not go through. Nothing was changed. (${raw.slice(0, 160)})`;
}
