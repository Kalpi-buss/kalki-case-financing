use super::*;
use crate::{Error, Outcome, PAUSE_COOLDOWN, PAUSE_LIMIT};

#[test]
fn pause_blocks_deposits_funding_results_and_pay_ins() {
    // Deposits.
    let s = Setup::new();
    let c = s.deploy();
    c.pause(&s.terms.pauser);
    assert!(c.paused());
    assert_eq!(err(c.try_deposit(&s.backers[0], &U)), Error::Paused);
    // Funding.
    let mut s = Setup::new();
    let esc = s.with_escrow();
    let c = s.deploy();
    s.fill(&c);
    c.pause(&s.terms.admin);
    assert_eq!(
        err(c.try_fund_escrow(&s.team0(), &esc.props)),
        Error::Paused
    );
    // Result approvals.
    let (s, _esc, id) = funded();
    let c = CaseFundingClient::new(&s.e, &id);
    c.pause(&s.terms.pauser);
    assert_eq!(
        err(c.try_approve_result(&s.team0(), &Outcome::Won)),
        Error::Paused
    );
    // Pay-ins.
    let (s, _esc, id) = funded();
    let c = CaseFundingClient::new(&s.e, &id);
    decide(&s, &c, Outcome::Won);
    c.pause(&s.terms.pauser);
    assert_eq!(err(c.try_pay_in(&U)), Error::Paused);
}

#[test]
fn refunds_and_claims_work_while_paused() {
    // Refund of a missed target.
    let s = Setup::new();
    let c = s.deploy();
    c.deposit(&s.backers[0], &(30 * U));
    s.at(s.terms.fund_deadline);
    c.pause(&s.terms.pauser);
    assert_eq!(c.refund(&s.backers[0]), 30 * U);
    // Claim on a won case, and crediting a step's refund.
    let (s, esc, id) = funded();
    let c = CaseFundingClient::new(&s.e, &id);
    esc.refund_step(&s.e, &s, 2, &id);
    decide(&s, &c, Outcome::Won);
    c.pay_in(&(10 * U));
    c.pause(&s.terms.pauser);
    c.record_refund(&s.team0(), &2);
    assert!(c.claim(&s.backers[0]) > 0);
}

#[test]
fn pause_lapses_after_14_days() {
    let s = Setup::new();
    let c = s.deploy();
    c.pause(&s.terms.pauser);
    s.at(START + PAUSE_LIMIT - 1);
    assert!(c.paused());
    s.at(START + PAUSE_LIMIT);
    assert!(!c.paused());
    s.at(START + 9 * DAY + PAUSE_LIMIT);
    let _ = c;
}

#[test]
fn pause_by_anyone_else_refused() {
    let s = Setup::new();
    let c = s.deploy();
    assert_eq!(err(c.try_pause(&s.team0())), Error::NotAdmin);
    assert_eq!(err(c.try_pause(&s.terms.outside)), Error::NotAdmin);
    assert!(!c.paused());
}

#[test]
fn only_the_admin_lifts_the_pause() {
    let s = Setup::new();
    let c = s.deploy();
    c.pause(&s.terms.pauser);
    assert_eq!(err(c.try_unpause(&s.terms.pauser)), Error::NotAdmin);
    c.unpause(&s.terms.admin);
    assert!(!c.paused());
    c.deposit(&s.backers[0], &U);
}

#[test]
fn pause_cannot_be_renewed_back_to_back() {
    // Reviewer's case: re-pausing just before the lapse used to keep deposits
    // blocked for ever.
    let s = Setup::new();
    let c = s.deploy();
    c.pause(&s.terms.pauser);
    s.at(START + PAUSE_LIMIT - 1);
    assert_eq!(err(c.try_pause(&s.terms.pauser)), Error::PauseCooldown);
    assert_eq!(err(c.try_pause(&s.terms.admin)), Error::PauseCooldown);
    s.at(START + PAUSE_LIMIT);
    assert!(!c.paused());
    s.at(START + PAUSE_LIMIT + PAUSE_COOLDOWN - 1);
    assert_eq!(err(c.try_pause(&s.terms.pauser)), Error::PauseCooldown);
    s.at(START + PAUSE_LIMIT + PAUSE_COOLDOWN);
    c.pause(&s.terms.pauser);
    assert!(c.paused());
}

#[test]
fn cooldown_runs_from_an_early_lift() {
    let s = Setup::new();
    let c = s.deploy();
    c.pause(&s.terms.pauser);
    s.at(START + DAY);
    c.unpause(&s.terms.admin);
    assert!(!c.paused());
    s.at(START + DAY + PAUSE_COOLDOWN - 1);
    assert_eq!(err(c.try_pause(&s.terms.pauser)), Error::PauseCooldown);
    s.at(START + DAY + PAUSE_COOLDOWN);
    c.pause(&s.terms.pauser);
}

#[test]
fn paused_until_shows_when_the_pause_ends() {
    let s = Setup::new();
    let c = s.deploy();
    assert_eq!(c.paused_until(), 0);
    c.pause(&s.terms.pauser);
    assert_eq!(c.paused_until(), START + PAUSE_LIMIT);
    s.at(START + DAY);
    c.unpause(&s.terms.admin);
    assert_eq!(c.paused_until(), START + DAY);
    assert!(!c.paused());
}
