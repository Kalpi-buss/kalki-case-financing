import { Buffer } from "buffer";
import { Address } from "@stellar/stellar-sdk";
import {
  AssembledTransaction,
  Client as ContractClient,
  ClientOptions as ContractClientOptions,
  MethodOptions,
  Result,
  Spec as ContractSpec,
} from "@stellar/stellar-sdk/contract";
import type {
  u32,
  i32,
  u64,
  i64,
  u128,
  i128,
  u256,
  i256,
  Option,
  Timepoint,
  Duration,
} from "@stellar/stellar-sdk/contract";
export * from "@stellar/stellar-sdk";
export * as contract from "@stellar/stellar-sdk/contract";
export * as rpc from "@stellar/stellar-sdk/rpc";

if (typeof window !== "undefined") {
  //@ts-ignore Buffer exists
  window.Buffer = window.Buffer || Buffer;
}


export const networks = {
  testnet: {
    networkPassphrase: "Test SDF Network ; September 2015",
    contractId: "CAKFRTMNDMEGDWGEKNCM6XGPP4Y6NMWAGKHGAJGHEMMJUGE5M52DMSC2",
  }
} as const


export interface Roles {
  admin: string;
  approvers: Array<string>;
  dispute_resolvers: Array<string>;
  observers: Array<string>;
  platform: string;
  release_signers: Array<string>;
  service_providers: Array<string>;
}


export interface Escrow {
  description: string;
  engagement_id: string;
  milestones: Array<Milestone>;
  platform_fee: u32;
  receiver_memo: u32;
  roles: Roles;
  title: string;
  trustline: Trustline;
}


export interface Dispute {
  is_disputed: boolean;
  reason: string;
  resolved: boolean;
}


export interface Milestone {
  amount: i128;
  approvals: MilestoneApprovals;
  description: string;
  dispute: Dispute;
  evidence: string;
  receiver: string;
  released: boolean;
  status: string;
}


export interface Trustline {
  address: string;
}


export interface MilestoneApprovals {
  approval_count: u32;
  approved_by: Array<string>;
  target: u32;
}

export const Errors = {
  /**
   * A listing term is out of range or inconsistent.
   */
  1: {message:"BadTerms"},
  /**
   * The cap is above 10,000 test USDC.
   */
  2: {message:"CapTooHigh"},
  /**
   * The platform fee is not 0.
   */
  3: {message:"FeeNotZero"},
  /**
   * The address is not an approved backer.
   */
  4: {message:"NotBacker"},
  /**
   * Amount must be above zero.
   */
  5: {message:"BadAmount"},
  /**
   * Deposits are closed (deadline passed or case funded).
   */
  6: {message:"DepositsClosed"},
  /**
   * The deposit would take the total above the target.
   */
  7: {message:"OverTarget"},
  /**
   * Refunds are not open: the deadline has not passed, or the target was reached.
   */
  8: {message:"RefundNotOpen"},
  /**
   * Nothing to pay this backer.
   */
  9: {message:"NothingOwed"},
  /**
   * Only the two team signers, the outside signer or the backup may do this.
   */
  10: {message:"NotSigner"},
  /**
   * The escrow cannot be funded now: target not reached, already funded, or past the end date.
   */
  11: {message:"NotFundable"},
  /**
   * The escrow's terms do not match the listing (token, total, platform fee).
   */
  12: {message:"EscrowMismatch"},
  /**
   * The escrow has not been funded.
   */
  13: {message:"NotFunded"},
  /**
   * The escrow has no step with this index.
   */
  14: {message:"NoSuchStep"},
  /**
   * The step has not been resolved by the dispute resolver.
   */
  15: {message:"StepNotResolved"},
  /**
   * The step was released to the law firm, so nothing came back.
   */
  16: {message:"StepReleased"},
  /**
   * This step, or the final sweep, was already recorded.
   */
  17: {message:"AlreadyRecorded"},
  /**
   * No uncounted money to credit.
   */
  18: {message:"NothingToCredit"},
  /**
   * This signer already approved the result.
   */
  19: {message:"AlreadyApproved"},
  /**
   * A different result is already being approved.
   */
  20: {message:"OutcomeMismatch"},
  /**
   * The result already has its approvals; it cannot be recorded twice.
   */
  21: {message:"ResultDecided"},
  /**
   * No result is being approved.
   */
  22: {message:"NoResult"},
  /**
   * Only the outside signer or the backup may cancel a result.
   */
  23: {message:"NotCanceller"},
  /**
   * The 24-hour wait is over; the result is final.
   */
  24: {message:"WaitOver"},
  /**
   * No final result yet.
   */
  25: {message:"NotFinal"},
  /**
   * The case was lost: there is no recovery to pay in.
   */
  26: {message:"NoRecovery"},
  /**
   * The pay-in would take recovery above the backers' part.
   */
  27: {message:"OverBackersPart"},
  /**
   * Claims open when the result is final or the end date has passed.
   */
  28: {message:"ClaimsNotOpen"},
  /**
   * The emergency pause is on. It never blocks refunds or claims.
   */
  29: {message:"Paused"},
  /**
   * Only the admin multisig (or, to set a pause, the pauser) may do this.
   */
  30: {message:"NotAdmin"},
  /**
   * A new pause must wait 14 days after the last one lapsed or was lifted.
   */
  31: {message:"PauseCooldown"}
}


/**
 * Running totals, in token base units.
 */
export interface State {
  /**
 * What the contract's own functions say it holds. A token transfer that did
 * not come through them is never added here.
 */
booked: i128;
  /**
 * Paid out to backers by `claim`.
 */
claimed: i128;
  /**
 * Refunds from the escrow matched to resolved steps, and the final sweep.
 */
credited: i128;
  /**
 * The escrow has been funded (exactly the target).
 */
funded: boolean;
  /**
 * Recovery paid in by the law firm for the backers.
 */
recovery: i128;
  /**
 * Sum of deposits paid back because the case was not funded.
 */
refunded: i128;
  /**
 * The final sweep of the escrow has been recorded.
 */
swept: boolean;
  /**
 * Sum of all deposits.
 */
total: i128;
}


/**
 * Listing terms. Fixed once, at deployment, and never changed: the contract
 * has no setter and no upgrade function.
 */
export interface Terms {
  /**
 * The admin multisig (needs an outside key). Also unpauses.
 */
admin: string;
  /**
 * Approved backer addresses. Only these may deposit.
 */
backers: Array<string>;
  /**
 * The most the law firm pays in from a recovery for the backers.
 */
backers_part: i128;
  /**
 * The named outside backup.
 */
backup: string;
  /**
 * At most MAX_CAP.
 */
cap: i128;
  /**
 * Unix seconds. After this, an unfunded case refunds and a funded case lets
 * backers claim what is left even without a result.
 */
end_date: u64;
  /**
 * The case's Trustless Work multi-release v2 escrow.
 */
escrow: string;
  /**
 * Platform fee in basis points. Must be 0 in this sprint.
 */
fee_bps: u32;
  /**
 * Unix seconds. Deposits close here; if the target is missed, refunds open.
 */
fund_deadline: u64;
  /**
 * The law firm's test account. It pays in the backers' part of a recovery.
 */
law_firm: string;
  /**
 * The outside signer.
 */
outside: string;
  /**
 * May set the emergency pause.
 */
pauser: string;
  /**
 * The escrow's dispute resolver: the resolver multisig (needs an outside key).
 */
resolver: string;
  /**
 * Deposits stop at the target; the escrow is funded with exactly this amount.
 */
target: i128;
  /**
 * The two team signers.
 */
team: Array<string>;
  /**
 * The token backers deposit: Circle's testnet USDC through its Stellar Asset Contract.
 */
token: string;
}


export interface Backer {
  /**
 * Paid to this backer by `claim` so far.
 */
claimed: i128;
  deposit: i128;
  refunded: boolean;
}

/**
 * The case's result.
 */
export type Outcome = {tag: "Won", values: void} | {tag: "Settled", values: void} | {tag: "Lost", values: void};


/**
 * A result being approved. It becomes final 24 hours after it has 2
 * approvals, one of them from an outside key, unless an outside key cancels it.
 */
export interface Pending {
  approvals: Array<string>;
  /**
 * Unix seconds when the result becomes final; 0 until the approvals are in.
 */
final_at: u64;
  outcome: Outcome;
}


/**
 * What the contract holds and owes, from a read-only call.
 */
export interface Solvency {
  /**
 * Token balance of the contract, including any stray transfer.
 */
held: i128;
  /**
 * Money still in the escrow for steps neither released nor resolved.
 */
in_escrow: i128;
  /**
 * What backers can still be paid from the contract: unrefunded deposits
 * before funding; afterwards credited refunds and recovery not yet claimed.
 */
owed: i128;
  /**
 * held >= owed.
 */
solvent: boolean;
}











export interface Client {
  /**
   * Construct and simulate a claim transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * A backer claims their share, in proportion to their deposit, of the
   * refunds credited and the recovery paid in, less what they have claimed.
   * Open once the result is final, or after the end date without one.
   */
  claim: ({who}: {who: string}, options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a pause transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * The admin multisig or the pauser sets the emergency pause. It lapses 14
   * days later by itself and never blocks refunds or claims. A new pause is
   * refused until 14 days after the last one lapsed or was lifted.
   */
  pause: ({by}: {by: string}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a state transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Running totals.
   */
  state: (options?: MethodOptions) => Promise<AssembledTransaction<State>>

  /**
   * Construct and simulate a terms transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * The listing terms.
   */
  terms: (options?: MethodOptions) => Promise<AssembledTransaction<Terms>>

  /**
   * Construct and simulate a backer transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * One backer's record.
   */
  backer: ({who}: {who: string}, options?: MethodOptions) => Promise<AssembledTransaction<Backer>>

  /**
   * Construct and simulate a extend transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Renews the case's storage up to the network maximum: the contract
   * instance, every backer's record and every recorded step. Anyone may call it.
   */
  extend: (options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a paused transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Whether the pause is on now.
   */
  paused: (options?: MethodOptions) => Promise<AssembledTransaction<boolean>>

  /**
   * Construct and simulate a pay_in transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * The law firm pays in the backers' part of a recovery, after a final Won
   * or Settled. Later pay-ins add up until the backers' part is reached.
   */
  pay_in: ({amount}: {amount: i128}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a refund transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Full refund of a backer's deposit when the target was missed by the
   * deadline, or the case was never funded by the end date.
   */
  refund: ({who}: {who: string}, options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a result transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * The final result, once the 24-hour wait is over.
   */
  result: (options?: MethodOptions) => Promise<AssembledTransaction<Option<Outcome>>>

  /**
   * Construct and simulate a deposit transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * An approved backer deposits `amount` before the deadline. The total never
   * goes above the target (which is at most the cap).
   */
  deposit: ({from, amount}: {from: string, amount: i128}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a unpause transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * The admin multisig lifts the pause early.
   */
  unpause: ({by}: {by: string}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a version transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Version of the contract interface.
   */
  version: (options?: MethodOptions) => Promise<AssembledTransaction<u32>>

  /**
   * Construct and simulate a solvency transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * What the contract holds and owes. Money still in the escrow is shown on
   * its own line.
   */
  solvency: (options?: MethodOptions) => Promise<AssembledTransaction<Solvency>>

  /**
   * Construct and simulate a claimable transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * What a backer could claim now, if claims were open.
   */
  claimable: ({who}: {who: string}, options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a fund_escrow transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Funds the escrow with exactly the target, in one call, once the target is
   * reached. `expected` must match the listing (see `escrow_matches`), and
   * Trustless Work refuses the call if its stored escrow differs from
   * `expected`, so the escrow's real roles, receivers and amounts are checked.
   */
  fund_escrow: ({signer, expected}: {signer: string, expected: Escrow}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a step_credit transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Whether a step's refund has been recorded, and for how much.
   */
  step_credit: ({step}: {step: u32}, options?: MethodOptions) => Promise<AssembledTransaction<Option<i128>>>

  /**
   * Construct and simulate a record_sweep transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Credits the escrow's final sweep (`withdraw_remaining_funds`), once per
   * case, capped at the escrow's unreleased, unresolved steps. The escrow
   * allows the sweep only once every step is released or resolved, and a
   * resolution must pay out the whole step, so money swept from a fully
   * processed escrow never matches a step and is never credited. Returns
   * the amount credited.
   */
  record_sweep: ({signer}: {signer: string}, options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a cancel_result transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * The outside signer or the backup cancels a result before it is final.
   */
  cancel_result: ({signer}: {signer: string}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a record_refund transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Credits the refund of one step. The step must be resolved and not
   * released; the credit is the smaller of the step less Trustless Work's
   * 0.3% and the money this contract holds but has not counted. Each step
   * is recorded once. Returns the amount credited.
   */
  record_refund: ({signer, step}: {signer: string, step: u32}, options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a approve_result transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * A signer approves a result. With 2 approvals, one from the outside signer
   * or the backup, the 24-hour wait starts. A result cannot be recorded twice.
   */
  approve_result: ({signer, outcome}: {signer: string, outcome: Outcome}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

  /**
   * Construct and simulate a pending_result transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * The result being approved or waiting, if any.
   */
  pending_result: (options?: MethodOptions) => Promise<AssembledTransaction<Option<Pending>>>

}
export class Client extends ContractClient {
  static async deploy<T = Client>(
        /** Constructor/Initialization Args for the contract's `__constructor` method */
        {terms}: {terms: Terms},
    /** Options for initializing a Client as well as for calling a method, with extras specific to deploying. */
    options: MethodOptions &
      Omit<ContractClientOptions, "contractId"> & {
        /** The hash of the Wasm blob, which must already be installed on-chain. */
        wasmHash: Buffer | string;
        /** Salt used to generate the contract's ID. Passed through to {@link Operation.createCustomContract}. Default: random. */
        salt?: Buffer | Uint8Array;
        /** The format used to decode `wasmHash`, if it's provided as a string. */
        format?: "hex" | "base64";
      }
  ): Promise<AssembledTransaction<T>> {
    return ContractClient.deploy({terms}, options)
  }
  constructor(public readonly options: ContractClientOptions) {
    super(
      new ContractSpec([ "AAAAAAAAAM1BIGJhY2tlciBjbGFpbXMgdGhlaXIgc2hhcmUsIGluIHByb3BvcnRpb24gdG8gdGhlaXIgZGVwb3NpdCwgb2YgdGhlCnJlZnVuZHMgY3JlZGl0ZWQgYW5kIHRoZSByZWNvdmVyeSBwYWlkIGluLCBsZXNzIHdoYXQgdGhleSBoYXZlIGNsYWltZWQuCk9wZW4gb25jZSB0aGUgcmVzdWx0IGlzIGZpbmFsLCBvciBhZnRlciB0aGUgZW5kIGRhdGUgd2l0aG91dCBvbmUuAAAAAAAABWNsYWltAAAAAAAAAQAAAAAAAAADd2hvAAAAABMAAAABAAAACw==",
        "AAAAAAAAAM5UaGUgYWRtaW4gbXVsdGlzaWcgb3IgdGhlIHBhdXNlciBzZXRzIHRoZSBlbWVyZ2VuY3kgcGF1c2UuIEl0IGxhcHNlcyAxNApkYXlzIGxhdGVyIGJ5IGl0c2VsZiBhbmQgbmV2ZXIgYmxvY2tzIHJlZnVuZHMgb3IgY2xhaW1zLiBBIG5ldyBwYXVzZSBpcwpyZWZ1c2VkIHVudGlsIDE0IGRheXMgYWZ0ZXIgdGhlIGxhc3Qgb25lIGxhcHNlZCBvciB3YXMgbGlmdGVkLgAAAAAABXBhdXNlAAAAAAAAAQAAAAAAAAACYnkAAAAAABMAAAAA",
        "AAAAAAAAAA9SdW5uaW5nIHRvdGFscy4AAAAABXN0YXRlAAAAAAAAAAAAAAEAAAfQAAAABVN0YXRlAAAA",
        "AAAAAAAAABJUaGUgbGlzdGluZyB0ZXJtcy4AAAAAAAV0ZXJtcwAAAAAAAAAAAAABAAAH0AAAAAVUZXJtcwAAAA==",
        "AAAAAAAAABRPbmUgYmFja2VyJ3MgcmVjb3JkLgAAAAZiYWNrZXIAAAAAAAEAAAAAAAAAA3dobwAAAAATAAAAAQAAB9AAAAAGQmFja2VyAAA=",
        "AAAAAAAAAI5SZW5ld3MgdGhlIGNhc2UncyBzdG9yYWdlIHVwIHRvIHRoZSBuZXR3b3JrIG1heGltdW06IHRoZSBjb250cmFjdAppbnN0YW5jZSwgZXZlcnkgYmFja2VyJ3MgcmVjb3JkIGFuZCBldmVyeSByZWNvcmRlZCBzdGVwLiBBbnlvbmUgbWF5IGNhbGwgaXQuAAAAAAAGZXh0ZW5kAAAAAAAAAAAAAA==",
        "AAAAAAAAABxXaGV0aGVyIHRoZSBwYXVzZSBpcyBvbiBub3cuAAAABnBhdXNlZAAAAAAAAAAAAAEAAAAB",
        "AAAAAAAAAIxUaGUgbGF3IGZpcm0gcGF5cyBpbiB0aGUgYmFja2VycycgcGFydCBvZiBhIHJlY292ZXJ5LCBhZnRlciBhIGZpbmFsIFdvbgpvciBTZXR0bGVkLiBMYXRlciBwYXktaW5zIGFkZCB1cCB1bnRpbCB0aGUgYmFja2VycycgcGFydCBpcyByZWFjaGVkLgAAAAZwYXlfaW4AAAAAAAEAAAAAAAAABmFtb3VudAAAAAAACwAAAAA=",
        "AAAAAAAAAHtGdWxsIHJlZnVuZCBvZiBhIGJhY2tlcidzIGRlcG9zaXQgd2hlbiB0aGUgdGFyZ2V0IHdhcyBtaXNzZWQgYnkgdGhlCmRlYWRsaW5lLCBvciB0aGUgY2FzZSB3YXMgbmV2ZXIgZnVuZGVkIGJ5IHRoZSBlbmQgZGF0ZS4AAAAABnJlZnVuZAAAAAAAAQAAAAAAAAADd2hvAAAAABMAAAABAAAACw==",
        "AAAAAAAAADBUaGUgZmluYWwgcmVzdWx0LCBvbmNlIHRoZSAyNC1ob3VyIHdhaXQgaXMgb3Zlci4AAAAGcmVzdWx0AAAAAAAAAAAAAQAAA+gAAAfQAAAAB091dGNvbWUA",
        "AAAAAAAAAHtBbiBhcHByb3ZlZCBiYWNrZXIgZGVwb3NpdHMgYGFtb3VudGAgYmVmb3JlIHRoZSBkZWFkbGluZS4gVGhlIHRvdGFsIG5ldmVyCmdvZXMgYWJvdmUgdGhlIHRhcmdldCAod2hpY2ggaXMgYXQgbW9zdCB0aGUgY2FwKS4AAAAAB2RlcG9zaXQAAAAAAgAAAAAAAAAEZnJvbQAAABMAAAAAAAAABmFtb3VudAAAAAAACwAAAAA=",
        "AAAAAAAAAClUaGUgYWRtaW4gbXVsdGlzaWcgbGlmdHMgdGhlIHBhdXNlIGVhcmx5LgAAAAAAAAd1bnBhdXNlAAAAAAEAAAAAAAAAAmJ5AAAAAAATAAAAAA==",
        "AAAAAAAAACJWZXJzaW9uIG9mIHRoZSBjb250cmFjdCBpbnRlcmZhY2UuAAAAAAAHdmVyc2lvbgAAAAAAAAAAAQAAAAQ=",
        "AAAAAAAAAFVXaGF0IHRoZSBjb250cmFjdCBob2xkcyBhbmQgb3dlcy4gTW9uZXkgc3RpbGwgaW4gdGhlIGVzY3JvdyBpcyBzaG93biBvbgppdHMgb3duIGxpbmUuAAAAAAAACHNvbHZlbmN5AAAAAAAAAAEAAAfQAAAACFNvbHZlbmN5",
        "AAAAAQAAAAAAAAAAAAAABVJvbGVzAAAAAAAABwAAAAAAAAAFYWRtaW4AAAAAAAATAAAAAAAAAAlhcHByb3ZlcnMAAAAAAAPqAAAAEwAAAAAAAAARZGlzcHV0ZV9yZXNvbHZlcnMAAAAAAAPqAAAAEwAAAAAAAAAJb2JzZXJ2ZXJzAAAAAAAD6gAAABMAAAAAAAAACHBsYXRmb3JtAAAAEwAAAAAAAAAPcmVsZWFzZV9zaWduZXJzAAAAA+oAAAATAAAAAAAAABFzZXJ2aWNlX3Byb3ZpZGVycwAAAAAAA+oAAAAT",
        "AAAAAQAAAAAAAAAAAAAABkVzY3JvdwAAAAAACAAAAAAAAAALZGVzY3JpcHRpb24AAAAAEAAAAAAAAAANZW5nYWdlbWVudF9pZAAAAAAAABAAAAAAAAAACm1pbGVzdG9uZXMAAAAAA+oAAAfQAAAACU1pbGVzdG9uZQAAAAAAAAAAAAAMcGxhdGZvcm1fZmVlAAAABAAAAAAAAAANcmVjZWl2ZXJfbWVtbwAAAAAAAAQAAAAAAAAABXJvbGVzAAAAAAAH0AAAAAVSb2xlcwAAAAAAAAAAAAAFdGl0bGUAAAAAAAAQAAAAAAAAAAl0cnVzdGxpbmUAAAAAAAfQAAAACVRydXN0bGluZQAAAA==",
        "AAAAAQAAAAAAAAAAAAAAB0Rpc3B1dGUAAAAAAwAAAAAAAAALaXNfZGlzcHV0ZWQAAAAAAQAAAAAAAAAGcmVhc29uAAAAAAAQAAAAAAAAAAhyZXNvbHZlZAAAAAE=",
        "AAAAAQAAAAAAAAAAAAAACU1pbGVzdG9uZQAAAAAAAAgAAAAAAAAABmFtb3VudAAAAAAACwAAAAAAAAAJYXBwcm92YWxzAAAAAAAH0AAAABJNaWxlc3RvbmVBcHByb3ZhbHMAAAAAAAAAAAALZGVzY3JpcHRpb24AAAAAEAAAAAAAAAAHZGlzcHV0ZQAAAAfQAAAAB0Rpc3B1dGUAAAAAAAAAAAhldmlkZW5jZQAAABAAAAAAAAAACHJlY2VpdmVyAAAAEwAAAAAAAAAIcmVsZWFzZWQAAAABAAAAAAAAAAZzdGF0dXMAAAAAABA=",
        "AAAAAQAAAAAAAAAAAAAACVRydXN0bGluZQAAAAAAAAEAAAAAAAAAB2FkZHJlc3MAAAAAEw==",
        "AAAAAQAAAAAAAAAAAAAAEk1pbGVzdG9uZUFwcHJvdmFscwAAAAAAAwAAAAAAAAAOYXBwcm92YWxfY291bnQAAAAAAAQAAAAAAAAAC2FwcHJvdmVkX2J5AAAAA+oAAAATAAAAAAAAAAZ0YXJnZXQAAAAAAAQ=",
        "AAAAAAAAADNXaGF0IGEgYmFja2VyIGNvdWxkIGNsYWltIG5vdywgaWYgY2xhaW1zIHdlcmUgb3Blbi4AAAAACWNsYWltYWJsZQAAAAAAAAEAAAAAAAAAA3dobwAAAAATAAAAAQAAAAs=",
        "AAAAAAAAAR1GdW5kcyB0aGUgZXNjcm93IHdpdGggZXhhY3RseSB0aGUgdGFyZ2V0LCBpbiBvbmUgY2FsbCwgb25jZSB0aGUgdGFyZ2V0IGlzCnJlYWNoZWQuIGBleHBlY3RlZGAgbXVzdCBtYXRjaCB0aGUgbGlzdGluZyAoc2VlIGBlc2Nyb3dfbWF0Y2hlc2ApLCBhbmQKVHJ1c3RsZXNzIFdvcmsgcmVmdXNlcyB0aGUgY2FsbCBpZiBpdHMgc3RvcmVkIGVzY3JvdyBkaWZmZXJzIGZyb20KYGV4cGVjdGVkYCwgc28gdGhlIGVzY3JvdydzIHJlYWwgcm9sZXMsIHJlY2VpdmVycyBhbmQgYW1vdW50cyBhcmUgY2hlY2tlZC4AAAAAAAALZnVuZF9lc2Nyb3cAAAAAAgAAAAAAAAAGc2lnbmVyAAAAAAATAAAAAAAAAAhleHBlY3RlZAAAB9AAAAAGRXNjcm93AAAAAAAA",
        "AAAAAAAAADxXaGV0aGVyIGEgc3RlcCdzIHJlZnVuZCBoYXMgYmVlbiByZWNvcmRlZCwgYW5kIGZvciBob3cgbXVjaC4AAAALc3RlcF9jcmVkaXQAAAAAAQAAAAAAAAAEc3RlcAAAAAQAAAABAAAD6AAAAAs=",
        "AAAAAAAAAXBDcmVkaXRzIHRoZSBlc2Nyb3cncyBmaW5hbCBzd2VlcCAoYHdpdGhkcmF3X3JlbWFpbmluZ19mdW5kc2ApLCBvbmNlIHBlcgpjYXNlLCBjYXBwZWQgYXQgdGhlIGVzY3JvdydzIHVucmVsZWFzZWQsIHVucmVzb2x2ZWQgc3RlcHMuIFRoZSBlc2Nyb3cKYWxsb3dzIHRoZSBzd2VlcCBvbmx5IG9uY2UgZXZlcnkgc3RlcCBpcyByZWxlYXNlZCBvciByZXNvbHZlZCwgYW5kIGEKcmVzb2x1dGlvbiBtdXN0IHBheSBvdXQgdGhlIHdob2xlIHN0ZXAsIHNvIG1vbmV5IHN3ZXB0IGZyb20gYSBmdWxseQpwcm9jZXNzZWQgZXNjcm93IG5ldmVyIG1hdGNoZXMgYSBzdGVwIGFuZCBpcyBuZXZlciBjcmVkaXRlZC4gUmV0dXJucwp0aGUgYW1vdW50IGNyZWRpdGVkLgAAAAxyZWNvcmRfc3dlZXAAAAABAAAAAAAAAAZzaWduZXIAAAAAABMAAAABAAAACw==",
        "AAAAAAAAADZMaXN0cyB0aGUgY2FzZS4gVGhlIHRlcm1zIGNhbiBuZXZlciBjaGFuZ2UgYWZ0ZXJ3YXJkcy4AAAAAAA1fX2NvbnN0cnVjdG9yAAAAAAAAAQAAAAAAAAAFdGVybXMAAAAAAAfQAAAABVRlcm1zAAAAAAAAAA==",
        "AAAAAAAAAEVUaGUgb3V0c2lkZSBzaWduZXIgb3IgdGhlIGJhY2t1cCBjYW5jZWxzIGEgcmVzdWx0IGJlZm9yZSBpdCBpcyBmaW5hbC4AAAAAAAANY2FuY2VsX3Jlc3VsdAAAAAAAAAEAAAAAAAAABnNpZ25lcgAAAAAAEwAAAAA=",
        "AAAAAAAAAPxDcmVkaXRzIHRoZSByZWZ1bmQgb2Ygb25lIHN0ZXAuIFRoZSBzdGVwIG11c3QgYmUgcmVzb2x2ZWQgYW5kIG5vdApyZWxlYXNlZDsgdGhlIGNyZWRpdCBpcyB0aGUgc21hbGxlciBvZiB0aGUgc3RlcCBsZXNzIFRydXN0bGVzcyBXb3JrJ3MKMC4zJSBhbmQgdGhlIG1vbmV5IHRoaXMgY29udHJhY3QgaG9sZHMgYnV0IGhhcyBub3QgY291bnRlZC4gRWFjaCBzdGVwCmlzIHJlY29yZGVkIG9uY2UuIFJldHVybnMgdGhlIGFtb3VudCBjcmVkaXRlZC4AAAANcmVjb3JkX3JlZnVuZAAAAAAAAAIAAAAAAAAABnNpZ25lcgAAAAAAEwAAAAAAAAAEc3RlcAAAAAQAAAABAAAACw==",
        "AAAAAAAAAJRBIHNpZ25lciBhcHByb3ZlcyBhIHJlc3VsdC4gV2l0aCAyIGFwcHJvdmFscywgb25lIGZyb20gdGhlIG91dHNpZGUgc2lnbmVyCm9yIHRoZSBiYWNrdXAsIHRoZSAyNC1ob3VyIHdhaXQgc3RhcnRzLiBBIHJlc3VsdCBjYW5ub3QgYmUgcmVjb3JkZWQgdHdpY2UuAAAADmFwcHJvdmVfcmVzdWx0AAAAAAACAAAAAAAAAAZzaWduZXIAAAAAABMAAAAAAAAAB291dGNvbWUAAAAH0AAAAAdPdXRjb21lAAAAAAA=",
        "AAAAAAAAAC1UaGUgcmVzdWx0IGJlaW5nIGFwcHJvdmVkIG9yIHdhaXRpbmcsIGlmIGFueS4AAAAAAAAOcGVuZGluZ19yZXN1bHQAAAAAAAAAAAABAAAD6AAAB9AAAAAHUGVuZGluZwA=",
        "AAAABAAAAAAAAAAAAAAABUVycm9yAAAAAAAAHwAAAC9BIGxpc3RpbmcgdGVybSBpcyBvdXQgb2YgcmFuZ2Ugb3IgaW5jb25zaXN0ZW50LgAAAAAIQmFkVGVybXMAAAABAAAAIlRoZSBjYXAgaXMgYWJvdmUgMTAsMDAwIHRlc3QgVVNEQy4AAAAAAApDYXBUb29IaWdoAAAAAAACAAAAGlRoZSBwbGF0Zm9ybSBmZWUgaXMgbm90IDAuAAAAAAAKRmVlTm90WmVybwAAAAAAAwAAACZUaGUgYWRkcmVzcyBpcyBub3QgYW4gYXBwcm92ZWQgYmFja2VyLgAAAAAACU5vdEJhY2tlcgAAAAAAAAQAAAAaQW1vdW50IG11c3QgYmUgYWJvdmUgemVyby4AAAAAAAlCYWRBbW91bnQAAAAAAAAFAAAANURlcG9zaXRzIGFyZSBjbG9zZWQgKGRlYWRsaW5lIHBhc3NlZCBvciBjYXNlIGZ1bmRlZCkuAAAAAAAADkRlcG9zaXRzQ2xvc2VkAAAAAAAGAAAAMlRoZSBkZXBvc2l0IHdvdWxkIHRha2UgdGhlIHRvdGFsIGFib3ZlIHRoZSB0YXJnZXQuAAAAAAAKT3ZlclRhcmdldAAAAAAABwAAAE1SZWZ1bmRzIGFyZSBub3Qgb3BlbjogdGhlIGRlYWRsaW5lIGhhcyBub3QgcGFzc2VkLCBvciB0aGUgdGFyZ2V0IHdhcyByZWFjaGVkLgAAAAAAAA1SZWZ1bmROb3RPcGVuAAAAAAAACAAAABtOb3RoaW5nIHRvIHBheSB0aGlzIGJhY2tlci4AAAAAC05vdGhpbmdPd2VkAAAAAAkAAABIT25seSB0aGUgdHdvIHRlYW0gc2lnbmVycywgdGhlIG91dHNpZGUgc2lnbmVyIG9yIHRoZSBiYWNrdXAgbWF5IGRvIHRoaXMuAAAACU5vdFNpZ25lcgAAAAAAAAoAAABaVGhlIGVzY3JvdyBjYW5ub3QgYmUgZnVuZGVkIG5vdzogdGFyZ2V0IG5vdCByZWFjaGVkLCBhbHJlYWR5IGZ1bmRlZCwgb3IgcGFzdCB0aGUgZW5kIGRhdGUuAAAAAAALTm90RnVuZGFibGUAAAAACwAAAElUaGUgZXNjcm93J3MgdGVybXMgZG8gbm90IG1hdGNoIHRoZSBsaXN0aW5nICh0b2tlbiwgdG90YWwsIHBsYXRmb3JtIGZlZSkuAAAAAAAADkVzY3Jvd01pc21hdGNoAAAAAAAMAAAAH1RoZSBlc2Nyb3cgaGFzIG5vdCBiZWVuIGZ1bmRlZC4AAAAACU5vdEZ1bmRlZAAAAAAAAA0AAAAnVGhlIGVzY3JvdyBoYXMgbm8gc3RlcCB3aXRoIHRoaXMgaW5kZXguAAAAAApOb1N1Y2hTdGVwAAAAAAAOAAAAN1RoZSBzdGVwIGhhcyBub3QgYmVlbiByZXNvbHZlZCBieSB0aGUgZGlzcHV0ZSByZXNvbHZlci4AAAAAD1N0ZXBOb3RSZXNvbHZlZAAAAAAPAAAAPFRoZSBzdGVwIHdhcyByZWxlYXNlZCB0byB0aGUgbGF3IGZpcm0sIHNvIG5vdGhpbmcgY2FtZSBiYWNrLgAAAAxTdGVwUmVsZWFzZWQAAAAQAAAANFRoaXMgc3RlcCwgb3IgdGhlIGZpbmFsIHN3ZWVwLCB3YXMgYWxyZWFkeSByZWNvcmRlZC4AAAAPQWxyZWFkeVJlY29yZGVkAAAAABEAAAAdTm8gdW5jb3VudGVkIG1vbmV5IHRvIGNyZWRpdC4AAAAAAAAPTm90aGluZ1RvQ3JlZGl0AAAAABIAAAAoVGhpcyBzaWduZXIgYWxyZWFkeSBhcHByb3ZlZCB0aGUgcmVzdWx0LgAAAA9BbHJlYWR5QXBwcm92ZWQAAAAAEwAAAC1BIGRpZmZlcmVudCByZXN1bHQgaXMgYWxyZWFkeSBiZWluZyBhcHByb3ZlZC4AAAAAAAAPT3V0Y29tZU1pc21hdGNoAAAAABQAAABCVGhlIHJlc3VsdCBhbHJlYWR5IGhhcyBpdHMgYXBwcm92YWxzOyBpdCBjYW5ub3QgYmUgcmVjb3JkZWQgdHdpY2UuAAAAAAANUmVzdWx0RGVjaWRlZAAAAAAAABUAAAAcTm8gcmVzdWx0IGlzIGJlaW5nIGFwcHJvdmVkLgAAAAhOb1Jlc3VsdAAAABYAAAA6T25seSB0aGUgb3V0c2lkZSBzaWduZXIgb3IgdGhlIGJhY2t1cCBtYXkgY2FuY2VsIGEgcmVzdWx0LgAAAAAADE5vdENhbmNlbGxlcgAAABcAAAAuVGhlIDI0LWhvdXIgd2FpdCBpcyBvdmVyOyB0aGUgcmVzdWx0IGlzIGZpbmFsLgAAAAAACFdhaXRPdmVyAAAAGAAAABRObyBmaW5hbCByZXN1bHQgeWV0LgAAAAhOb3RGaW5hbAAAABkAAAAyVGhlIGNhc2Ugd2FzIGxvc3Q6IHRoZXJlIGlzIG5vIHJlY292ZXJ5IHRvIHBheSBpbi4AAAAAAApOb1JlY292ZXJ5AAAAAAAaAAAAN1RoZSBwYXktaW4gd291bGQgdGFrZSByZWNvdmVyeSBhYm92ZSB0aGUgYmFja2VycycgcGFydC4AAAAAD092ZXJCYWNrZXJzUGFydAAAAAAbAAAAQENsYWltcyBvcGVuIHdoZW4gdGhlIHJlc3VsdCBpcyBmaW5hbCBvciB0aGUgZW5kIGRhdGUgaGFzIHBhc3NlZC4AAAANQ2xhaW1zTm90T3BlbgAAAAAAABwAAAA9VGhlIGVtZXJnZW5jeSBwYXVzZSBpcyBvbi4gSXQgbmV2ZXIgYmxvY2tzIHJlZnVuZHMgb3IgY2xhaW1zLgAAAAAAAAZQYXVzZWQAAAAAAB0AAABFT25seSB0aGUgYWRtaW4gbXVsdGlzaWcgKG9yLCB0byBzZXQgYSBwYXVzZSwgdGhlIHBhdXNlcikgbWF5IGRvIHRoaXMuAAAAAAAACE5vdEFkbWluAAAAHgAAAEZBIG5ldyBwYXVzZSBtdXN0IHdhaXQgMTQgZGF5cyBhZnRlciB0aGUgbGFzdCBvbmUgbGFwc2VkIG9yIHdhcyBsaWZ0ZWQuAAAAAAANUGF1c2VDb29sZG93bgAAAAAAAB8=",
        "AAAAAQAAACRSdW5uaW5nIHRvdGFscywgaW4gdG9rZW4gYmFzZSB1bml0cy4AAAAAAAAABVN0YXRlAAAAAAAACAAAAHRXaGF0IHRoZSBjb250cmFjdCdzIG93biBmdW5jdGlvbnMgc2F5IGl0IGhvbGRzLiBBIHRva2VuIHRyYW5zZmVyIHRoYXQgZGlkCm5vdCBjb21lIHRocm91Z2ggdGhlbSBpcyBuZXZlciBhZGRlZCBoZXJlLgAAAAZib29rZWQAAAAAAAsAAAAfUGFpZCBvdXQgdG8gYmFja2VycyBieSBgY2xhaW1gLgAAAAAHY2xhaW1lZAAAAAALAAAAR1JlZnVuZHMgZnJvbSB0aGUgZXNjcm93IG1hdGNoZWQgdG8gcmVzb2x2ZWQgc3RlcHMsIGFuZCB0aGUgZmluYWwgc3dlZXAuAAAAAAhjcmVkaXRlZAAAAAsAAAAwVGhlIGVzY3JvdyBoYXMgYmVlbiBmdW5kZWQgKGV4YWN0bHkgdGhlIHRhcmdldCkuAAAABmZ1bmRlZAAAAAAAAQAAADFSZWNvdmVyeSBwYWlkIGluIGJ5IHRoZSBsYXcgZmlybSBmb3IgdGhlIGJhY2tlcnMuAAAAAAAACHJlY292ZXJ5AAAACwAAADpTdW0gb2YgZGVwb3NpdHMgcGFpZCBiYWNrIGJlY2F1c2UgdGhlIGNhc2Ugd2FzIG5vdCBmdW5kZWQuAAAAAAAIcmVmdW5kZWQAAAALAAAAMFRoZSBmaW5hbCBzd2VlcCBvZiB0aGUgZXNjcm93IGhhcyBiZWVuIHJlY29yZGVkLgAAAAVzd2VwdAAAAAAAAAEAAAAUU3VtIG9mIGFsbCBkZXBvc2l0cy4AAAAFdG90YWwAAAAAAAAL",
        "AAAAAQAAAHBMaXN0aW5nIHRlcm1zLiBGaXhlZCBvbmNlLCBhdCBkZXBsb3ltZW50LCBhbmQgbmV2ZXIgY2hhbmdlZDogdGhlIGNvbnRyYWN0CmhhcyBubyBzZXR0ZXIgYW5kIG5vIHVwZ3JhZGUgZnVuY3Rpb24uAAAAAAAAAAVUZXJtcwAAAAAAABAAAAA5VGhlIGFkbWluIG11bHRpc2lnIChuZWVkcyBhbiBvdXRzaWRlIGtleSkuIEFsc28gdW5wYXVzZXMuAAAAAAAABWFkbWluAAAAAAAAEwAAADJBcHByb3ZlZCBiYWNrZXIgYWRkcmVzc2VzLiBPbmx5IHRoZXNlIG1heSBkZXBvc2l0LgAAAAAAB2JhY2tlcnMAAAAD6gAAABMAAAA+VGhlIG1vc3QgdGhlIGxhdyBmaXJtIHBheXMgaW4gZnJvbSBhIHJlY292ZXJ5IGZvciB0aGUgYmFja2Vycy4AAAAAAAxiYWNrZXJzX3BhcnQAAAALAAAAGVRoZSBuYW1lZCBvdXRzaWRlIGJhY2t1cC4AAAAAAAAGYmFja3VwAAAAAAATAAAAEEF0IG1vc3QgTUFYX0NBUC4AAAADY2FwAAAAAAsAAAB7VW5peCBzZWNvbmRzLiBBZnRlciB0aGlzLCBhbiB1bmZ1bmRlZCBjYXNlIHJlZnVuZHMgYW5kIGEgZnVuZGVkIGNhc2UgbGV0cwpiYWNrZXJzIGNsYWltIHdoYXQgaXMgbGVmdCBldmVuIHdpdGhvdXQgYSByZXN1bHQuAAAAAAhlbmRfZGF0ZQAAAAYAAAAyVGhlIGNhc2UncyBUcnVzdGxlc3MgV29yayBtdWx0aS1yZWxlYXNlIHYyIGVzY3Jvdy4AAAAAAAZlc2Nyb3cAAAAAABMAAAA3UGxhdGZvcm0gZmVlIGluIGJhc2lzIHBvaW50cy4gTXVzdCBiZSAwIGluIHRoaXMgc3ByaW50LgAAAAAHZmVlX2JwcwAAAAAEAAAASVVuaXggc2Vjb25kcy4gRGVwb3NpdHMgY2xvc2UgaGVyZTsgaWYgdGhlIHRhcmdldCBpcyBtaXNzZWQsIHJlZnVuZHMgb3Blbi4AAAAAAAANZnVuZF9kZWFkbGluZQAAAAAAAAYAAABIVGhlIGxhdyBmaXJtJ3MgdGVzdCBhY2NvdW50LiBJdCBwYXlzIGluIHRoZSBiYWNrZXJzJyBwYXJ0IG9mIGEgcmVjb3ZlcnkuAAAACGxhd19maXJtAAAAEwAAABNUaGUgb3V0c2lkZSBzaWduZXIuAAAAAAdvdXRzaWRlAAAAABMAAAAcTWF5IHNldCB0aGUgZW1lcmdlbmN5IHBhdXNlLgAAAAZwYXVzZXIAAAAAABMAAABMVGhlIGVzY3JvdydzIGRpc3B1dGUgcmVzb2x2ZXI6IHRoZSByZXNvbHZlciBtdWx0aXNpZyAobmVlZHMgYW4gb3V0c2lkZSBrZXkpLgAAAAhyZXNvbHZlcgAAABMAAABLRGVwb3NpdHMgc3RvcCBhdCB0aGUgdGFyZ2V0OyB0aGUgZXNjcm93IGlzIGZ1bmRlZCB3aXRoIGV4YWN0bHkgdGhpcyBhbW91bnQuAAAAAAZ0YXJnZXQAAAAAAAsAAAAVVGhlIHR3byB0ZWFtIHNpZ25lcnMuAAAAAAAABHRlYW0AAAPqAAAAEwAAAFRUaGUgdG9rZW4gYmFja2VycyBkZXBvc2l0OiBDaXJjbGUncyB0ZXN0bmV0IFVTREMgdGhyb3VnaCBpdHMgU3RlbGxhciBBc3NldCBDb250cmFjdC4AAAAFdG9rZW4AAAAAAAAT",
        "AAAAAQAAAAAAAAAAAAAABkJhY2tlcgAAAAAAAwAAACZQYWlkIHRvIHRoaXMgYmFja2VyIGJ5IGBjbGFpbWAgc28gZmFyLgAAAAAAB2NsYWltZWQAAAAACwAAAAAAAAAHZGVwb3NpdAAAAAALAAAAAAAAAAhyZWZ1bmRlZAAAAAE=",
        "AAAAAgAAABJUaGUgY2FzZSdzIHJlc3VsdC4AAAAAAAAAAAAHT3V0Y29tZQAAAAADAAAAAAAAAAAAAAADV29uAAAAAAAAAAAAAAAAB1NldHRsZWQAAAAAAAAAAAAAAAAETG9zdA==",
        "AAAAAQAAAI9BIHJlc3VsdCBiZWluZyBhcHByb3ZlZC4gSXQgYmVjb21lcyBmaW5hbCAyNCBob3VycyBhZnRlciBpdCBoYXMgMgphcHByb3ZhbHMsIG9uZSBvZiB0aGVtIGZyb20gYW4gb3V0c2lkZSBrZXksIHVubGVzcyBhbiBvdXRzaWRlIGtleSBjYW5jZWxzIGl0LgAAAAAAAAAAB1BlbmRpbmcAAAAAAwAAAAAAAAAJYXBwcm92YWxzAAAAAAAD6gAAABMAAABJVW5peCBzZWNvbmRzIHdoZW4gdGhlIHJlc3VsdCBiZWNvbWVzIGZpbmFsOyAwIHVudGlsIHRoZSBhcHByb3ZhbHMgYXJlIGluLgAAAAAAAAhmaW5hbF9hdAAAAAYAAAAAAAAAB291dGNvbWUAAAAH0AAAAAdPdXRjb21lAA==",
        "AAAAAQAAADhXaGF0IHRoZSBjb250cmFjdCBob2xkcyBhbmQgb3dlcywgZnJvbSBhIHJlYWQtb25seSBjYWxsLgAAAAAAAAAIU29sdmVuY3kAAAAEAAAAPFRva2VuIGJhbGFuY2Ugb2YgdGhlIGNvbnRyYWN0LCBpbmNsdWRpbmcgYW55IHN0cmF5IHRyYW5zZmVyLgAAAARoZWxkAAAACwAAAEJNb25leSBzdGlsbCBpbiB0aGUgZXNjcm93IGZvciBzdGVwcyBuZWl0aGVyIHJlbGVhc2VkIG5vciByZXNvbHZlZC4AAAAAAAlpbl9lc2Nyb3cAAAAAAAALAAAAj1doYXQgYmFja2VycyBjYW4gc3RpbGwgYmUgcGFpZCBmcm9tIHRoZSBjb250cmFjdDogdW5yZWZ1bmRlZCBkZXBvc2l0cwpiZWZvcmUgZnVuZGluZzsgYWZ0ZXJ3YXJkcyBjcmVkaXRlZCByZWZ1bmRzIGFuZCByZWNvdmVyeSBub3QgeWV0IGNsYWltZWQuAAAAAARvd2VkAAAACwAAAA1oZWxkID49IG93ZWQuAAAAAAAAB3NvbHZlbnQAAAAAAQ==",
        "AAAABQAAAAAAAAAAAAAAB0NsYWltZWQAAAAAAQAAAAdjbGFpbWVkAAAAAAIAAAAAAAAABmJhY2tlcgAAAAAAEwAAAAEAAAAAAAAABmFtb3VudAAAAAAACwAAAAAAAAAC",
        "AAAABQAAAAAAAAAAAAAACFBhdXNlU2V0AAAAAQAAAAlwYXVzZV9zZXQAAAAAAAACAAAAAAAAAAJieQAAAAAAEwAAAAEAAAAyVW5peCBzZWNvbmRzIHdoZW4gdGhlIHBhdXNlIGxhcHNlczsgMCB3aGVuIGxpZnRlZC4AAAAAAAV1bnRpbAAAAAAAAAYAAAAAAAAAAg==",
        "AAAABQAAAAAAAAAAAAAACFJlZnVuZGVkAAAAAQAAAAhyZWZ1bmRlZAAAAAIAAAAAAAAABmJhY2tlcgAAAAAAEwAAAAEAAAAAAAAABmFtb3VudAAAAAAACwAAAAAAAAAC",
        "AAAABQAAAAAAAAAAAAAACURlcG9zaXRlZAAAAAAAAAEAAAAJZGVwb3NpdGVkAAAAAAAAAgAAAAAAAAAGYmFja2VyAAAAAAATAAAAAQAAAAAAAAAGYW1vdW50AAAAAAALAAAAAAAAAAI=",
        "AAAABQAAAAAAAAAAAAAADEVzY3Jvd0Z1bmRlZAAAAAEAAAANZXNjcm93X2Z1bmRlZAAAAAAAAAMAAAAAAAAABmVzY3JvdwAAAAAAEwAAAAEAAAAAAAAABnNpZ25lcgAAAAAAEwAAAAAAAAAAAAAABmFtb3VudAAAAAAACwAAAAAAAAAC",
        "AAAABQAAAAAAAAAAAAAADVN3ZWVwQ3JlZGl0ZWQAAAAAAAABAAAADnN3ZWVwX2NyZWRpdGVkAAAAAAACAAAAAAAAAAZzaWduZXIAAAAAABMAAAAAAAAAAAAAAAZhbW91bnQAAAAAAAsAAAAAAAAAAg==",
        "AAAABQAAAAAAAAAAAAAADlJlY292ZXJ5UGFpZEluAAAAAAABAAAAEHJlY292ZXJ5X3BhaWRfaW4AAAACAAAAAAAAAAZhbW91bnQAAAAAAAsAAAAAAAAAAAAAAAV0b3RhbAAAAAAAAAsAAAAAAAAAAg==",
        "AAAABQAAAAAAAAAAAAAADlJlZnVuZENyZWRpdGVkAAAAAAABAAAAD3JlZnVuZF9jcmVkaXRlZAAAAAADAAAAAAAAAARzdGVwAAAABAAAAAEAAAAAAAAABnNpZ25lcgAAAAAAEwAAAAAAAAAAAAAABmFtb3VudAAAAAAACwAAAAAAAAAC",
        "AAAABQAAAAAAAAAAAAAADlJlc3VsdEFwcHJvdmVkAAAAAAABAAAAD3Jlc3VsdF9hcHByb3ZlZAAAAAADAAAAAAAAAAZzaWduZXIAAAAAABMAAAABAAAAAAAAAAdvdXRjb21lAAAAB9AAAAAHT3V0Y29tZQAAAAAAAAAAQTAgdW50aWwgdGhlIGFwcHJvdmFscyBhcmUgaW47IHRoZW4gd2hlbiB0aGUgcmVzdWx0IGJlY29tZXMgZmluYWwuAAAAAAAACGZpbmFsX2F0AAAABgAAAAAAAAAC",
        "AAAABQAAAAAAAAAAAAAAD1Jlc3VsdENhbmNlbGxlZAAAAAABAAAAEHJlc3VsdF9jYW5jZWxsZWQAAAABAAAAAAAAAAZzaWduZXIAAAAAABMAAAABAAAAAg==" ]),
      options
    )
  }
  public readonly fromJSON = {
    claim: this.txFromJSON<i128>,
        pause: this.txFromJSON<null>,
        state: this.txFromJSON<State>,
        terms: this.txFromJSON<Terms>,
        backer: this.txFromJSON<Backer>,
        extend: this.txFromJSON<null>,
        paused: this.txFromJSON<boolean>,
        pay_in: this.txFromJSON<null>,
        refund: this.txFromJSON<i128>,
        result: this.txFromJSON<Option<Outcome>>,
        deposit: this.txFromJSON<null>,
        unpause: this.txFromJSON<null>,
        version: this.txFromJSON<u32>,
        solvency: this.txFromJSON<Solvency>,
        claimable: this.txFromJSON<i128>,
        fund_escrow: this.txFromJSON<null>,
        step_credit: this.txFromJSON<Option<i128>>,
        record_sweep: this.txFromJSON<i128>,
        cancel_result: this.txFromJSON<null>,
        record_refund: this.txFromJSON<i128>,
        approve_result: this.txFromJSON<null>,
        pending_result: this.txFromJSON<Option<Pending>>
  }
}