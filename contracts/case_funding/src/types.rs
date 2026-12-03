use soroban_sdk::{contracterror, contracttype, Address, Vec};

/// 10,000 test USDC at 7 decimals: the largest cap a listing may set.
pub const MAX_CAP: i128 = 10_000 * 10_000_000;

/// Listing terms. Fixed once, at deployment, and never changed: the contract
/// has no setter and no upgrade function.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Terms {
    /// The token backers deposit: Circle's testnet USDC through its Stellar Asset Contract.
    pub token: Address,
    /// The case's Trustless Work multi-release v2 escrow.
    pub escrow: Address,
    /// The law firm's test account. It pays in the backers' part of a recovery.
    pub law_firm: Address,
    /// The admin multisig (needs an outside key). Also unpauses.
    pub admin: Address,
    /// May set the emergency pause.
    pub pauser: Address,
    /// The two team signers.
    pub team: Vec<Address>,
    /// The outside signer.
    pub outside: Address,
    /// The named outside backup.
    pub backup: Address,
    /// The escrow's dispute resolver: the resolver multisig (needs an outside key).
    pub resolver: Address,
    /// Approved backer addresses. Only these may deposit.
    pub backers: Vec<Address>,
    /// Deposits stop at the target; the escrow is funded with exactly this amount.
    pub target: i128,
    /// At most MAX_CAP.
    pub cap: i128,
    /// The most the law firm pays in from a recovery for the backers.
    pub backers_part: i128,
    /// Platform fee in basis points. Must be 0 in this sprint.
    pub fee_bps: u32,
    /// Unix seconds. Deposits close here; if the target is missed, refunds open.
    pub fund_deadline: u64,
    /// Unix seconds. After this, an unfunded case refunds and a funded case lets
    /// backers claim what is left even without a result.
    pub end_date: u64,
}

/// Running totals, in token base units.
#[contracttype]
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct State {
    /// Sum of all deposits.
    pub total: i128,
    /// Sum of deposits paid back because the case was not funded.
    pub refunded: i128,
    /// What the contract's own functions say it holds. A token transfer that did
    /// not come through them is never added here.
    pub booked: i128,
    /// The escrow has been funded (exactly the target).
    pub funded: bool,
    /// Refunds from the escrow matched to resolved steps, and the final sweep.
    pub credited: i128,
    /// The final sweep of the escrow has been recorded.
    pub swept: bool,
    /// Recovery paid in by the law firm for the backers.
    pub recovery: i128,
    /// Paid out to backers by `claim`.
    pub claimed: i128,
}

/// The case's result.
#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Outcome {
    Won,
    Settled,
    Lost,
}

/// A result being approved. It becomes final 24 hours after it has 2
/// approvals, one of them from an outside key, unless an outside key cancels it.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Pending {
    pub outcome: Outcome,
    pub approvals: Vec<Address>,
    /// Unix seconds when the result becomes final; 0 until the approvals are in.
    pub final_at: u64,
}

#[contracttype]
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct Backer {
    pub deposit: i128,
    pub refunded: bool,
    /// Paid to this backer by `claim` so far.
    pub claimed: i128,
}

#[contracttype]
#[derive(Clone)]
pub enum Key {
    Terms,
    State,
    Backer(Address),
    /// A step's refund has been recorded.
    Step(u32),
    /// The result, pending or final.
    Result,
    /// Unix seconds when the emergency pause lapses, or when it was lifted.
    PausedUntil,
    /// Steps whose refunds have been recorded, so `extend` can renew them.
    Recorded,
}

/// What the contract holds and owes, from a read-only call.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Solvency {
    /// Token balance of the contract, including any stray transfer.
    pub held: i128,
    /// What backers can still be paid from the contract: unrefunded deposits
    /// before funding; afterwards credited refunds and recovery not yet claimed.
    pub owed: i128,
    /// Money still in the escrow for steps neither released nor resolved.
    pub in_escrow: i128,
    /// held >= owed.
    pub solvent: bool,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// A listing term is out of range or inconsistent.
    BadTerms = 1,
    /// The cap is above 10,000 test USDC.
    CapTooHigh = 2,
    /// The platform fee is not 0.
    FeeNotZero = 3,
    /// The address is not an approved backer.
    NotBacker = 4,
    /// Amount must be above zero.
    BadAmount = 5,
    /// Deposits are closed (deadline passed or case funded).
    DepositsClosed = 6,
    /// The deposit would take the total above the target.
    OverTarget = 7,
    /// Refunds are not open: the deadline has not passed, or the target was reached.
    RefundNotOpen = 8,
    /// Nothing to pay this backer.
    NothingOwed = 9,
    /// Only the two team signers, the outside signer or the backup may do this.
    NotSigner = 10,
    /// The escrow cannot be funded now: target not reached, already funded, or past the end date.
    NotFundable = 11,
    /// The escrow's terms do not match the listing (token, total, platform fee).
    EscrowMismatch = 12,
    /// The escrow has not been funded.
    NotFunded = 13,
    /// The escrow has no step with this index.
    NoSuchStep = 14,
    /// The step has not been resolved by the dispute resolver.
    StepNotResolved = 15,
    /// The step was released to the law firm, so nothing came back.
    StepReleased = 16,
    /// This step, or the final sweep, was already recorded.
    AlreadyRecorded = 17,
    /// No uncounted money to credit.
    NothingToCredit = 18,
    /// This signer already approved the result.
    AlreadyApproved = 19,
    /// A different result is already being approved.
    OutcomeMismatch = 20,
    /// The result already has its approvals; it cannot be recorded twice.
    ResultDecided = 21,
    /// No result is being approved.
    NoResult = 22,
    /// Only the outside signer or the backup may cancel a result.
    NotCanceller = 23,
    /// The 24-hour wait is over; the result is final.
    WaitOver = 24,
    /// No final result yet.
    NotFinal = 25,
    /// The case was lost: there is no recovery to pay in.
    NoRecovery = 26,
    /// The pay-in would take recovery above the backers' part.
    OverBackersPart = 27,
    /// Claims open when the result is final or the end date has passed.
    ClaimsNotOpen = 28,
    /// The emergency pause is on. It never blocks refunds or claims.
    Paused = 29,
    /// Only the admin multisig (or, to set a pause, the pauser) may do this.
    NotAdmin = 30,
    /// A new pause must wait 14 days after the last one lapsed or was lifted.
    PauseCooldown = 31,
}
