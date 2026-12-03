#![no_std]
//! Case funding contract: one per financed court case, on Stellar testnet.
//!
//! Backers deposit test USDC toward a target. If the target is missed, each
//! backer takes back their full deposit. Once the target is reached, a signer
//! funds the case's Trustless Work escrow in one call, and refunds of missed
//! steps are credited only when they match a resolved step. Terms are fixed at listing and there
//! is no upgrade function, no token, no transfer of deposits and no personal data.

mod types;

/// Trustless Work multi-release escrow v2, pinned by WASM hash (see docs/DESIGN.md).
pub mod tw {
    soroban_sdk::contractimport!(file = "../../spike/wasm/tw_escrow_multi_release_develop_v2.wasm");
}

use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contract, contractimpl, panic_with_error, token, vec, Address, Env, IntoVal, Symbol, Vec,
};
pub use types::*;

/// Ledgers: about 30 days at 5 seconds a ledger, and the point at which to renew.
const TTL_EXTEND: u32 = 518_400;
const TTL_THRESHOLD: u32 = 432_000;
/// Interface version, raised with each set of functions added.
pub const VERSION: u32 = 2;

/// Trustless Work's fee on every release and refund: 0.3%.
const TW_FEE_BPS: i128 = 30;

#[contract]
pub struct CaseFunding;

fn terms(e: &Env) -> Terms {
    e.storage().instance().get(&Key::Terms).unwrap()
}

fn state(e: &Env) -> State {
    e.storage().instance().get(&Key::State).unwrap_or_default()
}

fn put_state(e: &Env, s: &State) {
    e.storage().instance().set(&Key::State, s);
}

fn backer(e: &Env, who: &Address) -> Backer {
    let k = Key::Backer(who.clone());
    let p = e.storage().persistent();
    match p.get(&k) {
        Some(b) => {
            p.extend_ttl(&k, TTL_THRESHOLD, TTL_EXTEND);
            b
        }
        None => Backer::default(),
    }
}

fn put_backer(e: &Env, who: &Address, b: &Backer) {
    let k = Key::Backer(who.clone());
    e.storage().persistent().set(&k, b);
    e.storage()
        .persistent()
        .extend_ttl(&k, TTL_THRESHOLD, TTL_EXTEND);
}

fn bump(e: &Env) {
    e.storage().instance().extend_ttl(TTL_THRESHOLD, TTL_EXTEND);
}

fn now(e: &Env) -> u64 {
    e.ledger().timestamp()
}

fn is_signer(t: &Terms, who: &Address) -> bool {
    t.team.contains(who) || *who == t.outside || *who == t.backup
}

fn require_signer(e: &Env, t: &Terms, who: &Address) {
    if !is_signer(t, who) {
        panic_with_error!(e, Error::NotSigner);
    }
    who.require_auth();
}

/// Money in the contract that its own functions have not counted.
fn uncounted(e: &Env, t: &Terms, s: &State) -> i128 {
    let held = token::Client::new(e, &t.token).balance(&e.current_contract_address());
    (held - s.booked).max(0)
}

/// The escrow must match the listing before it is funded: token, total and a
/// zero platform fee; only the outside signer and the backup can release; the
/// approvers are the outside signer and the two team signers; the resolver
/// multisig resolves; the admin multisig administers; the law firm is the only
/// service provider and receives every step.
fn escrow_matches(e: &Env, t: &Terms, x: &tw::Escrow) -> bool {
    let r = &x.roles;
    let sum: i128 = x.milestones.iter().map(|m| m.amount).sum();
    let same_set = |got: &Vec<Address>, want: &Vec<Address>| {
        got.len() == want.len()
            && want.iter().all(|w| got.contains(&w))
            && got.iter().all(|g| want.contains(&g))
    };
    let approvers = vec![
        e,
        t.outside.clone(),
        t.team.get_unchecked(0),
        t.team.get_unchecked(1),
    ];
    x.trustline.address == t.token
        && sum == t.target
        && x.platform_fee == 0
        && same_set(
            &r.release_signers,
            &vec![e, t.outside.clone(), t.backup.clone()],
        )
        && same_set(&r.approvers, &approvers)
        && same_set(&r.dispute_resolvers, &vec![e, t.resolver.clone()])
        && same_set(&r.service_providers, &vec![e, t.law_firm.clone()])
        && r.admin == t.admin
        && !x.milestones.is_empty()
        && x.milestones.iter().all(|m| m.receiver == t.law_firm)
}

fn check_terms(e: &Env, t: &Terms) {
    if t.fee_bps != 0 {
        panic_with_error!(e, Error::FeeNotZero);
    }
    if t.cap > MAX_CAP {
        panic_with_error!(e, Error::CapTooHigh);
    }
    let bad = t.target <= 0
        || t.target > t.cap
        || t.backers_part < 0
        || t.team.len() != 2
        || t.backers.is_empty()
        || t.fund_deadline <= now(e)
        || t.end_date <= t.fund_deadline
        || t.outside == t.backup
        || t.resolver == t.outside
        || t.resolver == t.backup
        || t.team.contains(&t.resolver)
        || t.team.contains(&t.outside)
        || t.team.contains(&t.backup)
        || t.team.get_unchecked(0) == t.team.get_unchecked(1);
    if bad {
        panic_with_error!(e, Error::BadTerms);
    }
    for (i, b) in t.backers.iter().enumerate() {
        for c in t.backers.iter().skip(i + 1) {
            if b == c {
                panic_with_error!(e, Error::BadTerms);
            }
        }
    }
}

#[contractimpl]
impl CaseFunding {
    /// Lists the case. The terms can never change afterwards.
    pub fn __constructor(e: Env, terms: Terms) {
        check_terms(&e, &terms);
        e.storage().instance().set(&Key::Terms, &terms);
        put_state(&e, &State::default());
        bump(&e);
    }

    /// Version of the contract interface.
    pub fn version(_e: Env) -> u32 {
        VERSION
    }

    /// The listing terms.
    pub fn terms(e: Env) -> Terms {
        terms(&e)
    }

    /// Running totals.
    pub fn state(e: Env) -> State {
        state(&e)
    }

    /// One backer's record.
    pub fn backer(e: Env, who: Address) -> Backer {
        backer(&e, &who)
    }

    /// An approved backer deposits `amount` before the deadline. The total never
    /// goes above the target (which is at most the cap).
    pub fn deposit(e: Env, from: Address, amount: i128) {
        from.require_auth();
        let t = terms(&e);
        if amount <= 0 {
            panic_with_error!(&e, Error::BadAmount);
        }
        if !t.backers.contains(&from) {
            panic_with_error!(&e, Error::NotBacker);
        }
        if now(&e) >= t.fund_deadline {
            panic_with_error!(&e, Error::DepositsClosed);
        }
        let mut s = state(&e);
        if s.total + amount > t.target {
            panic_with_error!(&e, Error::OverTarget);
        }
        token::Client::new(&e, &t.token).transfer(&from, &e.current_contract_address(), &amount);
        let mut b = backer(&e, &from);
        b.deposit += amount;
        put_backer(&e, &from, &b);
        s.total += amount;
        s.booked += amount;
        put_state(&e, &s);
        bump(&e);
    }

    /// Full refund of a backer's deposit when the target was missed by the
    /// deadline, or the case was never funded by the end date.
    pub fn refund(e: Env, who: Address) -> i128 {
        who.require_auth();
        let t = terms(&e);
        let mut s = state(&e);
        let missed = now(&e) >= t.fund_deadline && s.total < t.target;
        let lapsed = now(&e) >= t.end_date && !s.funded;
        if !(missed || lapsed) {
            panic_with_error!(&e, Error::RefundNotOpen);
        }
        let mut b = backer(&e, &who);
        if b.refunded || b.deposit == 0 {
            panic_with_error!(&e, Error::NothingOwed);
        }
        b.refunded = true;
        put_backer(&e, &who, &b);
        s.refunded += b.deposit;
        s.booked -= b.deposit;
        put_state(&e, &s);
        token::Client::new(&e, &t.token).transfer(&e.current_contract_address(), &who, &b.deposit);
        bump(&e);
        b.deposit
    }

    /// Funds the escrow with exactly the target, in one call, once the target is
    /// reached. `expected` must match the listing (see `escrow_matches`), and
    /// Trustless Work refuses the call if its stored escrow differs from
    /// `expected`, so the escrow's real roles, receivers and amounts are checked.
    pub fn fund_escrow(e: Env, signer: Address, expected: tw::Escrow) {
        let t = terms(&e);
        require_signer(&e, &t, &signer);
        let mut s = state(&e);
        if s.funded || s.total != t.target || now(&e) >= t.end_date {
            panic_with_error!(&e, Error::NotFundable);
        }
        if !escrow_matches(&e, &t, &expected) {
            panic_with_error!(&e, Error::EscrowMismatch);
        }
        s.funded = true;
        s.booked -= t.target;
        put_state(&e, &s);
        let me = e.current_contract_address();
        // fund_escrow calls token.transfer(me, escrow, amount) one call deeper,
        // so this contract authorises that transfer itself (see spike/SPIKE.md).
        e.authorize_as_current_contract(vec![
            &e,
            InvokerContractAuthEntry::Contract(SubContractInvocation {
                context: ContractContext {
                    contract: t.token.clone(),
                    fn_name: Symbol::new(&e, "transfer"),
                    args: (me.clone(), t.escrow.clone(), t.target).into_val(&e),
                },
                sub_invocations: vec![&e],
            }),
        ]);
        tw::Client::new(&e, &t.escrow).fund_escrow(&me, &expected, &t.target);
        bump(&e);
    }

    /// Credits the refund of one step. The step must be resolved and not
    /// released; the credit is the smaller of the step less Trustless Work's
    /// 0.3% and the money this contract holds but has not counted. Each step
    /// is recorded once. Returns the amount credited.
    pub fn record_refund(e: Env, signer: Address, step: u32) -> i128 {
        let t = terms(&e);
        require_signer(&e, &t, &signer);
        let mut s = state(&e);
        if !s.funded {
            panic_with_error!(&e, Error::NotFunded);
        }
        let k = Key::Step(step);
        if e.storage().persistent().has(&k) {
            panic_with_error!(&e, Error::AlreadyRecorded);
        }
        let esc = tw::Client::new(&e, &t.escrow).get_escrow();
        let m = match esc.milestones.get(step) {
            Some(m) => m,
            None => panic_with_error!(&e, Error::NoSuchStep),
        };
        if m.released {
            panic_with_error!(&e, Error::StepReleased);
        }
        if !m.dispute.resolved {
            panic_with_error!(&e, Error::StepNotResolved);
        }
        let net = m.amount - m.amount * TW_FEE_BPS / 10_000;
        let credit = net.min(uncounted(&e, &t, &s));
        if credit <= 0 {
            panic_with_error!(&e, Error::NothingToCredit);
        }
        e.storage().persistent().set(&k, &credit);
        e.storage()
            .persistent()
            .extend_ttl(&k, TTL_THRESHOLD, TTL_EXTEND);
        s.credited += credit;
        s.booked += credit;
        put_state(&e, &s);
        bump(&e);
        credit
    }

    /// Credits the escrow's final sweep (`withdraw_remaining_funds`), once per
    /// case, capped at the escrow's unreleased, unresolved steps. The escrow
    /// allows the sweep only once every step is released or resolved, and a
    /// resolution must pay out the whole step, so money swept from a fully
    /// processed escrow never matches a step and is never credited. Returns
    /// the amount credited.
    pub fn record_sweep(e: Env, signer: Address) -> i128 {
        let t = terms(&e);
        require_signer(&e, &t, &signer);
        let mut s = state(&e);
        if !s.funded {
            panic_with_error!(&e, Error::NotFunded);
        }
        if s.swept {
            panic_with_error!(&e, Error::AlreadyRecorded);
        }
        let esc = tw::Client::new(&e, &t.escrow).get_escrow();
        let open: i128 = esc
            .milestones
            .iter()
            .filter(|m| !m.released && !m.dispute.resolved)
            .map(|m| m.amount)
            .sum();
        let credit = open.min(uncounted(&e, &t, &s));
        if credit <= 0 {
            panic_with_error!(&e, Error::NothingToCredit);
        }
        s.swept = true;
        s.credited += credit;
        s.booked += credit;
        put_state(&e, &s);
        bump(&e);
        credit
    }

    /// Whether a step's refund has been recorded, and for how much.
    pub fn step_credit(e: Env, step: u32) -> Option<i128> {
        e.storage().persistent().get(&Key::Step(step))
    }

    /// Renews the case's storage life. Anyone may call it.
    pub fn extend(e: Env) {
        bump(&e);
    }
}

#[cfg(test)]
mod test;
