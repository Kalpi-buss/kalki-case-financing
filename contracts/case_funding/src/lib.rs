#![no_std]
//! Case funding contract: one per financed court case, on Stellar testnet.
//!
//! Backers deposit test USDC toward a target. If the target is missed, each
//! backer takes back their full deposit. Once the target is reached, a signer
//! funds the case's Trustless Work escrow in one call, and refunds of missed
//! steps are credited only when they match a resolved step. A result (Won,
//! Settled or Lost) needs 2 of 3 approvals, one from an outside key, and waits
//! 24 hours. The law firm pays in the backers' part of a recovery and each
//! backer claims their share, in proportion to their deposit. An emergency
//! pause lapses after 14 days and never blocks refunds or claims, and a
//! read-only call reports solvency. Terms are fixed at listing and there
//! is no upgrade function, no token, no transfer of deposits and no personal data.

mod events;
mod types;

/// Trustless Work multi-release escrow v2, pinned by WASM hash (see docs/DESIGN.md).
pub mod tw {
    soroban_sdk::contractimport!(file = "../../spike/wasm/tw_escrow_multi_release_develop_v2.wasm");
}

use events::*;
use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contract, contractimpl, panic_with_error, token, vec, Address, Env, IntoVal, Symbol, Vec,
};
pub use types::*;

/// Ledgers: about 30 days at 5 seconds a ledger, and the point at which to renew.
const TTL_EXTEND: u32 = 518_400;
const TTL_THRESHOLD: u32 = 432_000;
/// Interface version, raised with each set of functions added.
pub const VERSION: u32 = 4;

/// An emergency pause lapses after 14 days.
pub const PAUSE_LIMIT: u64 = 14 * 86_400;

/// A new pause may start only this long after the last one ended, so the
/// pause cannot be renewed back to back.
pub const PAUSE_COOLDOWN: u64 = 14 * 86_400;

/// The wait between a result's approvals and it becoming final.
pub const RESULT_WAIT: u64 = 86_400;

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

fn is_outside(t: &Terms, who: &Address) -> bool {
    *who == t.outside || *who == t.backup
}

fn pending(e: &Env) -> Option<Pending> {
    e.storage().instance().get(&Key::Result)
}

/// The final result, if the 24-hour wait is over.
fn final_result(e: &Env) -> Option<Outcome> {
    match pending(e) {
        Some(p) if p.final_at != 0 && now(e) >= p.final_at => Some(p.outcome),
        _ => None,
    }
}

/// What a backer may still claim: their share, in proportion to their deposit,
/// of everything credited and paid in, less what they have claimed.
fn owed_to(s: &State, b: &Backer) -> i128 {
    if s.total == 0 || b.refunded {
        return 0;
    }
    (s.credited + s.recovery) * b.deposit / s.total - b.claimed
}

fn paused_until(e: &Env) -> u64 {
    e.storage().instance().get(&Key::PausedUntil).unwrap_or(0)
}

/// Checked on each call that the pause covers; it lapses by itself.
fn not_paused(e: &Env) {
    if now(e) < paused_until(e) {
        panic_with_error!(e, Error::Paused);
    }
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
        not_paused(&e);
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
        token::Client::new(&e, &t.token).transfer(&from, e.current_contract_address(), &amount);
        let mut b = backer(&e, &from);
        b.deposit += amount;
        put_backer(&e, &from, &b);
        s.total += amount;
        s.booked += amount;
        put_state(&e, &s);
        Deposited {
            backer: from,
            amount,
        }
        .publish(&e);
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
        Refunded {
            backer: who,
            amount: b.deposit,
        }
        .publish(&e);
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
        not_paused(&e);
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
        EscrowFunded {
            escrow: t.escrow,
            signer,
            amount: t.target,
        }
        .publish(&e);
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
        let mut rec: Vec<u32> = e
            .storage()
            .instance()
            .get(&Key::Recorded)
            .unwrap_or(Vec::new(&e));
        rec.push_back(step);
        e.storage().instance().set(&Key::Recorded, &rec);
        e.storage()
            .persistent()
            .extend_ttl(&k, TTL_THRESHOLD, TTL_EXTEND);
        s.credited += credit;
        s.booked += credit;
        put_state(&e, &s);
        RefundCredited {
            step,
            signer,
            amount: credit,
        }
        .publish(&e);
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
        SweepCredited {
            signer,
            amount: credit,
        }
        .publish(&e);
        bump(&e);
        credit
    }

    /// A signer approves a result. With 2 approvals, one from the outside signer
    /// or the backup, the 24-hour wait starts. A result cannot be recorded twice.
    pub fn approve_result(e: Env, signer: Address, outcome: Outcome) {
        let t = terms(&e);
        require_signer(&e, &t, &signer);
        not_paused(&e);
        if !state(&e).funded {
            panic_with_error!(&e, Error::NotFunded);
        }
        let mut p = pending(&e).unwrap_or(Pending {
            outcome,
            approvals: Vec::new(&e),
            final_at: 0,
        });
        if p.final_at != 0 {
            panic_with_error!(&e, Error::ResultDecided);
        }
        if p.outcome != outcome {
            panic_with_error!(&e, Error::OutcomeMismatch);
        }
        if p.approvals.contains(&signer) {
            panic_with_error!(&e, Error::AlreadyApproved);
        }
        p.approvals.push_back(signer.clone());
        if p.approvals.len() >= 2 && p.approvals.iter().any(|a| is_outside(&t, &a)) {
            p.final_at = now(&e) + RESULT_WAIT;
        }
        e.storage().instance().set(&Key::Result, &p);
        ResultApproved {
            signer,
            outcome,
            final_at: p.final_at,
        }
        .publish(&e);
        bump(&e);
    }

    /// The outside signer or the backup cancels a result before it is final.
    pub fn cancel_result(e: Env, signer: Address) {
        let t = terms(&e);
        if !is_outside(&t, &signer) {
            panic_with_error!(&e, Error::NotCanceller);
        }
        signer.require_auth();
        let p = match pending(&e) {
            Some(p) => p,
            None => panic_with_error!(&e, Error::NoResult),
        };
        if p.final_at != 0 && now(&e) >= p.final_at {
            panic_with_error!(&e, Error::WaitOver);
        }
        e.storage().instance().remove(&Key::Result);
        ResultCancelled { signer }.publish(&e);
        bump(&e);
    }

    /// The final result, once the 24-hour wait is over.
    pub fn result(e: Env) -> Option<Outcome> {
        final_result(&e)
    }

    /// The result being approved or waiting, if any.
    pub fn pending_result(e: Env) -> Option<Pending> {
        pending(&e)
    }

    /// The law firm pays in the backers' part of a recovery, after a final Won
    /// or Settled. Later pay-ins add up until the backers' part is reached.
    pub fn pay_in(e: Env, amount: i128) {
        let t = terms(&e);
        t.law_firm.require_auth();
        not_paused(&e);
        match final_result(&e) {
            None => panic_with_error!(&e, Error::NotFinal),
            Some(Outcome::Lost) => panic_with_error!(&e, Error::NoRecovery),
            Some(_) => {}
        }
        if amount <= 0 {
            panic_with_error!(&e, Error::BadAmount);
        }
        let mut s = state(&e);
        if s.recovery + amount > t.backers_part {
            panic_with_error!(&e, Error::OverBackersPart);
        }
        token::Client::new(&e, &t.token).transfer(
            &t.law_firm,
            e.current_contract_address(),
            &amount,
        );
        s.recovery += amount;
        s.booked += amount;
        put_state(&e, &s);
        RecoveryPaidIn {
            amount,
            total: s.recovery,
        }
        .publish(&e);
        bump(&e);
    }

    /// A backer claims their share, in proportion to their deposit, of the
    /// refunds credited and the recovery paid in, less what they have claimed.
    /// Open once the result is final, or after the end date without one.
    pub fn claim(e: Env, who: Address) -> i128 {
        who.require_auth();
        let t = terms(&e);
        let mut s = state(&e);
        if !s.funded {
            panic_with_error!(&e, Error::NotFunded);
        }
        if final_result(&e).is_none() && now(&e) < t.end_date {
            panic_with_error!(&e, Error::ClaimsNotOpen);
        }
        let mut b = backer(&e, &who);
        let pay = owed_to(&s, &b);
        if pay <= 0 {
            panic_with_error!(&e, Error::NothingOwed);
        }
        b.claimed += pay;
        put_backer(&e, &who, &b);
        s.claimed += pay;
        s.booked -= pay;
        put_state(&e, &s);
        token::Client::new(&e, &t.token).transfer(&e.current_contract_address(), &who, &pay);
        Claimed {
            backer: who,
            amount: pay,
        }
        .publish(&e);
        bump(&e);
        pay
    }

    /// What a backer could claim now, if claims were open.
    pub fn claimable(e: Env, who: Address) -> i128 {
        owed_to(&state(&e), &backer(&e, &who)).max(0)
    }

    /// Whether a step's refund has been recorded, and for how much.
    pub fn step_credit(e: Env, step: u32) -> Option<i128> {
        e.storage().persistent().get(&Key::Step(step))
    }

    /// The admin multisig or the pauser sets the emergency pause. It lapses 14
    /// days later by itself and never blocks refunds or claims. A new pause is
    /// refused until 14 days after the last one lapsed or was lifted.
    pub fn pause(e: Env, by: Address) {
        let t = terms(&e);
        if by != t.admin && by != t.pauser {
            panic_with_error!(&e, Error::NotAdmin);
        }
        by.require_auth();
        if now(&e) < paused_until(&e) + PAUSE_COOLDOWN {
            panic_with_error!(&e, Error::PauseCooldown);
        }
        let until = now(&e) + PAUSE_LIMIT;
        e.storage().instance().set(&Key::PausedUntil, &until);
        PauseSet { by, until }.publish(&e);
        bump(&e);
    }

    /// The admin multisig lifts the pause early.
    pub fn unpause(e: Env, by: Address) {
        let t = terms(&e);
        if by != t.admin {
            panic_with_error!(&e, Error::NotAdmin);
        }
        by.require_auth();
        // The pause ends now; the cooldown for the next one starts now.
        let end = now(&e).min(paused_until(&e));
        e.storage().instance().set(&Key::PausedUntil, &end);
        PauseSet { by, until: 0 }.publish(&e);
        bump(&e);
    }

    /// Unix seconds when the current pause lapses, or when the last pause ended
    /// (lapsed or lifted); 0 if the case was never paused. The pause is on while
    /// the ledger time is before this; a new pause may start 14 days after it.
    pub fn paused_until(e: Env) -> u64 {
        paused_until(&e)
    }

    /// Whether the pause is on now.
    pub fn paused(e: Env) -> bool {
        now(&e) < paused_until(&e)
    }

    /// What the contract holds and owes. Money still in the escrow is shown on
    /// its own line.
    pub fn solvency(e: Env) -> Solvency {
        let t = terms(&e);
        let s = state(&e);
        let held = token::Client::new(&e, &t.token).balance(&e.current_contract_address());
        let (owed, in_escrow) = if s.funded {
            let esc = tw::Client::new(&e, &t.escrow).get_escrow();
            let open: i128 = esc
                .milestones
                .iter()
                .filter(|m| !m.released && !m.dispute.resolved)
                .map(|m| m.amount)
                .sum();
            (s.credited + s.recovery - s.claimed, open)
        } else {
            (s.total - s.refunded, 0)
        };
        Solvency {
            held,
            owed,
            in_escrow,
            solvent: held >= owed,
        }
    }

    /// Renews the case's storage up to the network maximum: the contract
    /// instance, every backer's record and every recorded step. Anyone may call it.
    pub fn extend(e: Env) {
        let max = e.storage().max_ttl();
        e.storage().instance().extend_ttl(max, max);
        let p = e.storage().persistent();
        for b in terms(&e).backers.iter() {
            let k = Key::Backer(b);
            if p.has(&k) {
                p.extend_ttl(&k, max, max);
            }
        }
        let rec: Vec<u32> = e
            .storage()
            .instance()
            .get(&Key::Recorded)
            .unwrap_or(Vec::new(&e));
        for step in rec.iter() {
            p.extend_ttl(&Key::Step(step), max, max);
        }
    }
}

#[cfg(test)]
mod test;
