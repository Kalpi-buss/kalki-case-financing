#![no_std]
//! Eligibility registry: which wallets may put money in, without personal data on chain.
//!
//! NOT PART OF THE SPRINT. Later-phase work (phase 1 rehearsal on testnet), not billed to
//! the Instawards award, not deployed, and not called by the case funding contract. See
//! docs/ELIGIBILITY.md.
//!
//! How it works. People and businesses are checked off chain (identity, owners, sanctions,
//! wallet screening, where they live, the participation rule counsel chooses). A checker key
//! then signs a short record for one wallet. The backer submits that record from the same
//! wallet. This contract checks the signature and the limits and stores an approval. A
//! later contract that takes deposits (a later contract that takes deposits for several cases) asks this registry to `consume`
//! an amount before it accepts a deposit.
//!
//! What is on chain: the wallet address, an opaque holder id (a keyed hash the checker
//! makes for one person or entity, so all wallets of one person count against one cap), a tier, caps,
//! dates, a nonce and a hash of the checker's decision. No name, document, country or
//! birth date.
//!
//! Limits that hold even if the checker key is stolen: every record expires within
//! `max_ttl`, no record grants more than `person_cap`, one holder never gets more than
//! `person_cap` across all its wallets, and at most `daily_new` new wallets are approved
//! per day. The admin (the admin multisig, which needs the outside key) can revoke and
//! hold at once; every other admin change (new checker key, limits, a new deposit
//! contract, releasing a hold, undoing a revocation, a new admin) waits 48 hours in public,
//! and the revoker can cancel it in that time.
//!
//! Refunds and claims never need a current approval: a deposit contract checks only
//! `is_held` on payouts, which is true only for a sanctions hold set by the admin.

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error,
    xdr::ToXdr, Address, BytesN, Env, Vec,
};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    WrongNetwork = 1,
    WrongRegistry = 2,
    NotYetValid = 3,
    Expired = 4,
    TooLong = 5,
    BadTier = 6,
    BadCap = 7,
    NonceUsed = 8,
    Revoked = 9,
    Held = 10,
    WalletType = 11,
    OtherHolder = 12,
    DailyLimit = 13,
    NotApproved = 14,
    OverCap = 15,
    OverPersonCap = 16,
    NotConsumer = 17,
    NotAllowed = 18,
    BadAmount = 19,
    BadConfig = 20,
    TooEarly = 21,
    Stale = 22,
    NoSuchChange = 23,
    CheckerStopped = 24,
}

/// What the checker signs. Encoded with `to_xdr` exactly as stored here; the off-chain
/// signer must build the same value (a Soroban map, keys in this order).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Record {
    pub network: BytesN<32>,  // the network id (hash of the passphrase)
    pub registry: Address,    // this contract, so a record cannot be used anywhere else
    pub backer: Address,      // the depositing wallet
    pub holder: BytesN<32>,   // opaque keyed hash of one checked person or entity
    pub tier: u32,            // 1 person, 2 accredited, 3 entity, 4 non-US
    pub cap: i128,            // most this wallet may put in over its life
    pub signers: BytesN<32>,  // hash of the account's signer set at approval (watched off chain)
    pub issued_at: u64,       // ledger seconds
    pub expiry: u64,          // ledger seconds
    pub nonce: BytesN<32>,    // used once
    pub decision: BytesN<32>, // salted hash of the checker's decision id
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Approval {
    pub holder: BytesN<32>,
    pub tier: u32,
    pub cap: i128,
    pub used: i128,
    pub signers: BytesN<32>,
    pub expiry: u64,
    pub decision: BytesN<32>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    pub max_ttl: u64, // longest a record may live, seconds (90 days for a 506(c) letter)
    pub person_cap: i128, // most one holder may put in across all wallets
    pub daily_new: u32, // most new wallets approved per 24 hours
    pub wallets: Vec<BytesN<32>>, // contract-wallet code hashes accepted; classic accounts always
}

/// Whom a revocation or hold applies to.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Who {
    Wallet(Address),
    Holder(BytesN<32>),
}

/// An admin change that waits `DELAY` before it can be carried out. Changes that only
/// make the registry stricter (revoke, hold, removing a deposit contract) are immediate.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Change {
    Checker(BytesN<32>),
    Config(Config),
    Revoker(Address),
    AddConsumer(Address),
    Release(Who),
    Unrevoke(Who),
    Admin(Address),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Pending {
    pub change: Change,
    pub eta: u64, // earliest time it can be carried out
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Status {
    None,
    Approved,
    Lapsed,
    Revoked,
    Held,
}

#[contracttype]
enum Key {
    Admin,
    Revoker,
    Checker,
    Config,
    Consumer(Address),
    Approval(Address),
    HolderUsed(BytesN<32>),
    Nonce(BytesN<32>),
    Revoked(Who),
    Held(Who),
    Day(u64),
    Pending(u32),
    NextId,
}

// ---- events (no personal data) ----

#[contractevent]
pub struct Approved {
    #[topic]
    pub backer: Address,
    pub tier: u32,
    pub cap: i128,
    pub expiry: u64,
}

#[contractevent]
pub struct Consumed {
    #[topic]
    pub backer: Address,
    pub consumer: Address,
    pub amount: i128,
}

#[contractevent]
pub struct RevokedSet {
    pub who: Who,
    pub on: bool,
}

#[contractevent]
pub struct HeldSet {
    pub who: Who,
    pub on: bool,
}

#[contractevent]
pub struct CheckerStopped {}

#[contractevent]
pub struct Proposed {
    #[topic]
    pub id: u32,
    pub change: Change,
    pub eta: u64,
}

#[contractevent]
pub struct Executed {
    #[topic]
    pub id: u32,
    pub change: Change,
}

#[contractevent]
pub struct Cancelled {
    #[topic]
    pub id: u32,
    pub by: Address,
}

#[contractevent]
pub struct ConsumerSet {
    #[topic]
    pub consumer: Address,
    pub on: bool,
}

const DAY: u64 = 86_400;
/// Every admin change waits this long after it is proposed, in public, so backers, the
/// outside people and the revoker can see it and the revoker or admin can cancel it.
/// Fixed in code: no setting can shorten it.
pub const DELAY: u64 = 2 * DAY;
/// A proposal not carried out within this window after its eta lapses.
pub const WINDOW: u64 = 14 * DAY;
const BUMP_LOW: u32 = 17_280 * 30; // about 30 days of ledgers
const BUMP_HIGH: u32 = 17_280 * 180; // about 180 days

fn bump_instance(e: &Env) {
    e.storage().instance().extend_ttl(BUMP_LOW, BUMP_HIGH);
}

fn put<V: soroban_sdk::IntoVal<Env, soroban_sdk::Val>>(e: &Env, k: &Key, v: &V) {
    e.storage().persistent().set(k, v);
    e.storage().persistent().extend_ttl(k, BUMP_LOW, BUMP_HIGH);
}

fn has(e: &Env, k: &Key) -> bool {
    e.storage().persistent().has(k)
}

fn admin(e: &Env) -> Address {
    e.storage().instance().get(&Key::Admin).unwrap()
}

fn config(e: &Env) -> Config {
    e.storage().instance().get(&Key::Config).unwrap()
}

fn check_config(e: &Env, c: &Config) {
    if c.max_ttl == 0 || c.max_ttl > 366 * DAY || c.person_cap <= 0 || c.daily_new == 0 {
        panic_with_error!(e, Error::BadConfig);
    }
}

fn revoked(e: &Env, wallet: &Address, holder: &BytesN<32>) -> bool {
    has(e, &Key::Revoked(Who::Wallet(wallet.clone())))
        || has(e, &Key::Revoked(Who::Holder(holder.clone())))
}

fn held_wallet(e: &Env, wallet: &Address) -> bool {
    if has(e, &Key::Held(Who::Wallet(wallet.clone()))) {
        return true;
    }
    let a: Option<Approval> = e.storage().persistent().get(&Key::Approval(wallet.clone()));
    match a {
        Some(a) => has(e, &Key::Held(Who::Holder(a.holder))),
        None => false,
    }
}

fn admin_or_revoker(e: &Env, by: &Address) {
    by.require_auth();
    let rv: Address = e.storage().instance().get(&Key::Revoker).unwrap();
    if *by != admin(e) && *by != rv {
        panic_with_error!(e, Error::NotAllowed);
    }
}

#[contract]
pub struct Eligibility;

#[contractimpl]
impl Eligibility {
    /// `admin` is meant to be the admin multisig (outside key needed); `revoker` an
    /// operations account that can only revoke; `checker` the ed25519 public key that signs
    /// records.
    pub fn __constructor(
        e: Env,
        admin: Address,
        revoker: Address,
        checker: BytesN<32>,
        config: Config,
        consumers: Vec<Address>,
    ) {
        check_config(&e, &config);
        let s = e.storage().instance();
        s.set(&Key::Admin, &admin);
        s.set(&Key::Revoker, &revoker);
        s.set(&Key::Checker, &checker);
        s.set(&Key::Config, &config);
        s.set(&Key::NextId, &0u32);
        for c in consumers.iter() {
            put(&e, &Key::Consumer(c), &true);
        }
        bump_instance(&e);
    }

    /// The backer submits the record the checker signed for this wallet.
    pub fn register(e: Env, record: Record, signature: BytesN<64>) {
        record.backer.require_auth();
        bump_instance(&e);
        let c = config(&e);
        let now = e.ledger().timestamp();

        if record.network != e.ledger().network_id() {
            panic_with_error!(&e, Error::WrongNetwork);
        }
        if record.registry != e.current_contract_address() {
            panic_with_error!(&e, Error::WrongRegistry);
        }
        let checker: BytesN<32> = e.storage().instance().get(&Key::Checker).unwrap();
        // A stopped key is all zeros; refuse it explicitly rather than verify against it.
        if checker == BytesN::from_array(&e, &[0u8; 32]) {
            panic_with_error!(&e, Error::CheckerStopped);
        }
        e.crypto()
            .ed25519_verify(&checker, &record.clone().to_xdr(&e), &signature);

        if record.issued_at > now {
            panic_with_error!(&e, Error::NotYetValid);
        }
        if record.expiry <= now {
            panic_with_error!(&e, Error::Expired);
        }
        if record.expiry - record.issued_at > c.max_ttl {
            panic_with_error!(&e, Error::TooLong);
        }
        if record.tier == 0 || record.tier > 4 {
            panic_with_error!(&e, Error::BadTier);
        }
        if record.cap <= 0 || record.cap > c.person_cap {
            panic_with_error!(&e, Error::BadCap);
        }
        // Only classic accounts (whose signers can be watched off chain) and contract
        // wallets whose code the admin has accepted.
        match record.backer.executable() {
            Some(soroban_sdk::Executable::Account) => {}
            Some(soroban_sdk::Executable::Wasm(h)) if c.wallets.contains(&h) => {}
            _ => panic_with_error!(&e, Error::WalletType),
        }
        let nk = Key::Nonce(record.nonce.clone());
        if has(&e, &nk) {
            panic_with_error!(&e, Error::NonceUsed);
        }
        if revoked(&e, &record.backer, &record.holder) {
            panic_with_error!(&e, Error::Revoked);
        }
        if has(&e, &Key::Held(Who::Wallet(record.backer.clone())))
            || has(&e, &Key::Held(Who::Holder(record.holder.clone())))
        {
            panic_with_error!(&e, Error::Held);
        }

        let ak = Key::Approval(record.backer.clone());
        let prev: Option<Approval> = e.storage().persistent().get(&ak);
        let used = match &prev {
            // A wallet stays with the holder it was first approved for.
            Some(p) if p.holder != record.holder => panic_with_error!(&e, Error::OtherHolder),
            Some(p) => p.used,
            None => {
                let dk = Key::Day(now / DAY);
                let n: u32 = e.storage().temporary().get(&dk).unwrap_or(0);
                if n >= c.daily_new {
                    panic_with_error!(&e, Error::DailyLimit);
                }
                e.storage().temporary().set(&dk, &(n + 1));
                e.storage()
                    .temporary()
                    .extend_ttl(&dk, 17_280 * 2, 17_280 * 2);
                0
            }
        };
        if record.cap < used {
            panic_with_error!(&e, Error::BadCap);
        }

        put(&e, &nk, &true);
        let a = Approval {
            holder: record.holder,
            tier: record.tier,
            cap: record.cap,
            used,
            signers: record.signers,
            expiry: record.expiry,
            decision: record.decision,
        };
        put(&e, &ak, &a);
        Approved {
            backer: record.backer,
            tier: a.tier,
            cap: a.cap,
            expiry: a.expiry,
        }
        .publish(&e);
    }

    /// Called by an accepted consumer contract before it takes `amount` from `backer`.
    /// Returns the backer's tier.
    pub fn consume(e: Env, consumer: Address, backer: Address, amount: i128) -> u32 {
        consumer.require_auth();
        bump_instance(&e);
        if !has(&e, &Key::Consumer(consumer.clone())) {
            panic_with_error!(&e, Error::NotConsumer);
        }
        if amount <= 0 {
            panic_with_error!(&e, Error::BadAmount);
        }
        let ak = Key::Approval(backer.clone());
        let mut a: Approval = match e.storage().persistent().get(&ak) {
            Some(a) => a,
            None => panic_with_error!(&e, Error::NotApproved),
        };
        if e.ledger().timestamp() >= a.expiry {
            panic_with_error!(&e, Error::Expired);
        }
        if revoked(&e, &backer, &a.holder) {
            panic_with_error!(&e, Error::Revoked);
        }
        if held_wallet(&e, &backer) {
            panic_with_error!(&e, Error::Held);
        }
        let used = a.used.checked_add(amount).unwrap();
        if used > a.cap {
            panic_with_error!(&e, Error::OverCap);
        }
        let hk = Key::HolderUsed(a.holder.clone());
        let hu: i128 = e.storage().persistent().get(&hk).unwrap_or(0);
        let hu = hu.checked_add(amount).unwrap();
        if hu > config(&e).person_cap {
            panic_with_error!(&e, Error::OverPersonCap);
        }
        a.used = used;
        put(&e, &ak, &a);
        put(&e, &hk, &hu);
        Consumed {
            backer,
            consumer,
            amount,
        }
        .publish(&e);
        a.tier
    }

    /// True only under a sanctions hold. A deposit contract checks this on payouts; nothing
    /// else (lapse, revocation) ever stops a refund or claim.
    pub fn is_held(e: Env, backer: Address) -> bool {
        held_wallet(&e, &backer)
    }

    pub fn status(e: Env, backer: Address) -> Status {
        let a: Option<Approval> = e.storage().persistent().get(&Key::Approval(backer.clone()));
        if held_wallet(&e, &backer) {
            return Status::Held;
        }
        match a {
            None => Status::None,
            Some(a) if revoked(&e, &backer, &a.holder) => Status::Revoked,
            Some(a) if e.ledger().timestamp() >= a.expiry => Status::Lapsed,
            Some(_) => Status::Approved,
        }
    }

    pub fn approval(e: Env, backer: Address) -> Option<Approval> {
        e.storage().persistent().get(&Key::Approval(backer))
    }

    pub fn holder_used(e: Env, holder: BytesN<32>) -> i128 {
        e.storage()
            .persistent()
            .get(&Key::HolderUsed(holder))
            .unwrap_or(0)
    }

    pub fn config(e: Env) -> Config {
        config(&e)
    }

    // ---- revocation: the revoker or the admin; only the admin undoes it ----

    pub fn revoke(e: Env, by: Address, who: Who) {
        admin_or_revoker(&e, &by);
        put(&e, &Key::Revoked(who.clone()), &true);
        RevokedSet { who, on: true }.publish(&e);
    }

    // ---- sanctions hold: admin only (outside key), public; release waits DELAY ----

    pub fn hold(e: Env, who: Who) {
        admin(&e).require_auth();
        put(&e, &Key::Held(who.clone()), &true);
        HeldSet { who, on: true }.publish(&e);
    }

    // ---- admin: stricter changes now, every other change after DELAY ----

    /// Immediate: a deposit contract can be removed at once.
    pub fn remove_consumer(e: Env, consumer: Address) {
        admin(&e).require_auth();
        e.storage()
            .persistent()
            .remove(&Key::Consumer(consumer.clone()));
        ConsumerSet {
            consumer,
            on: false,
        }
        .publish(&e);
    }

    /// Immediate: stops the checker key (for a stolen key). No new record is accepted until
    /// a new key is set, which waits DELAY. Existing approvals are not touched.
    pub fn stop_checker(e: Env) {
        admin(&e).require_auth();
        let zero = BytesN::from_array(&e, &[0u8; 32]);
        e.storage().instance().set(&Key::Checker, &zero);
        CheckerStopped {}.publish(&e);
    }

    /// Proposes a change; it can be carried out from `now + DELAY` until `WINDOW` after that.
    pub fn propose(e: Env, change: Change) -> u32 {
        admin(&e).require_auth();
        bump_instance(&e);
        if let Change::Config(c) = &change {
            check_config(&e, c);
        }
        let id: u32 = e.storage().instance().get(&Key::NextId).unwrap_or(0);
        e.storage().instance().set(&Key::NextId, &(id + 1));
        let eta = e.ledger().timestamp() + DELAY;
        put(
            &e,
            &Key::Pending(id),
            &Pending {
                change: change.clone(),
                eta,
            },
        );
        Proposed { id, change, eta }.publish(&e);
        id
    }

    /// Carries out a proposal after its delay. A new admin must also sign its own handover.
    pub fn execute(e: Env, id: u32) {
        admin(&e).require_auth();
        bump_instance(&e);
        let k = Key::Pending(id);
        let p: Pending = match e.storage().persistent().get(&k) {
            Some(p) => p,
            None => panic_with_error!(&e, Error::NoSuchChange),
        };
        let now = e.ledger().timestamp();
        if now < p.eta {
            panic_with_error!(&e, Error::TooEarly);
        }
        if now > p.eta + WINDOW {
            panic_with_error!(&e, Error::Stale);
        }
        e.storage().persistent().remove(&k);
        let i = e.storage().instance();
        match &p.change {
            Change::Checker(c) => i.set(&Key::Checker, c),
            Change::Config(c) => {
                check_config(&e, c);
                i.set(&Key::Config, c)
            }
            Change::Revoker(r) => i.set(&Key::Revoker, r),
            Change::AddConsumer(c) => {
                put(&e, &Key::Consumer(c.clone()), &true);
                ConsumerSet {
                    consumer: c.clone(),
                    on: true,
                }
                .publish(&e);
            }
            Change::Release(w) => {
                e.storage().persistent().remove(&Key::Held(w.clone()));
                HeldSet {
                    who: w.clone(),
                    on: false,
                }
                .publish(&e);
            }
            Change::Unrevoke(w) => {
                e.storage().persistent().remove(&Key::Revoked(w.clone()));
                RevokedSet {
                    who: w.clone(),
                    on: false,
                }
                .publish(&e);
            }
            Change::Admin(a) => {
                a.require_auth();
                i.set(&Key::Admin, a)
            }
        }
        Executed {
            id,
            change: p.change,
        }
        .publish(&e);
    }

    /// The revoker or the admin can cancel any pending change.
    /// The revoker cannot cancel its own replacement, so it can never block the admin forever.
    pub fn cancel(e: Env, by: Address, id: u32) {
        admin_or_revoker(&e, &by);
        let k = Key::Pending(id);
        let p: Pending = match e.storage().persistent().get(&k) {
            Some(p) => p,
            None => panic_with_error!(&e, Error::NoSuchChange),
        };
        if by != admin(&e) {
            if let Change::Revoker(_) = p.change {
                panic_with_error!(&e, Error::NotAllowed);
            }
        }
        e.storage().persistent().remove(&k);
        Cancelled { id, by }.publish(&e);
    }

    pub fn pending(e: Env, id: u32) -> Option<Pending> {
        e.storage().persistent().get(&Key::Pending(id))
    }

    pub fn checker(e: Env) -> BytesN<32> {
        e.storage().instance().get(&Key::Checker).unwrap()
    }
}

#[cfg(test)]
mod test;
