#![no_std]
//! Case funding contract: one per financed court case, on Stellar testnet.
//!
//! Backers deposit test USDC toward a target. If the target is missed, each
//! backer takes back their full deposit. Terms are fixed at listing and there
//! is no upgrade function, no token, no transfer of deposits and no personal data.

mod types;

use soroban_sdk::{contract, contractimpl, panic_with_error, token, Address, Env};
pub use types::*;

/// Ledgers: about 30 days at 5 seconds a ledger, and the point at which to renew.
const TTL_EXTEND: u32 = 518_400;
const TTL_THRESHOLD: u32 = 432_000;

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
        1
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
        let lapsed = now(&e) >= t.end_date;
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

    /// Renews the case's storage life. Anyone may call it.
    pub fn extend(e: Env) {
        bump(&e);
    }
}

#[cfg(test)]
mod test;
