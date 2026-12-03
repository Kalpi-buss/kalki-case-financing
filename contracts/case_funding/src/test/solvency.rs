use super::*;
use crate::Outcome;
use soroban_sdk::testutils::{
    storage::{Instance as _, Persistent as _},
    Events as _,
};

fn check(c: &CaseFundingClient) {
    let v = c.solvency();
    assert!(v.solvent, "not solvent: {v:?}");
    assert!(v.held >= v.owed);
}

#[test]
fn solvent_at_every_step_of_a_full_run() {
    let (s, esc, id) = funded();
    let c = CaseFundingClient::new(&s.e, &id);
    check(&c);
    assert_eq!(c.solvency().in_escrow, 100 * U);
    esc.release_step(&s.e, &s, 0);
    check(&c);
    esc.refund_step(&s.e, &s, 1, &id);
    check(&c);
    c.record_refund(&s.team0(), &1);
    check(&c);
    s.tok().transfer(&s.outsider, &id, &(5 * U));
    check(&c);
    esc.release_step(&s.e, &s, 2);
    assert_eq!(c.solvency().in_escrow, 0);
    decide(&s, &c, Outcome::Won);
    c.pay_in(&(60 * U));
    check(&c);
    for b in s.backers.iter() {
        c.claim(b);
        check(&c);
    }
    let v = c.solvency();
    assert_eq!(v.owed, 0);
    // Only the stray 5 and rounding dust are left.
    assert!(v.held >= 5 * U && v.held < 5 * U + 3);
}

#[test]
fn solvent_before_funding_and_after_refunds() {
    let s = Setup::new();
    let c = s.deploy();
    c.deposit(&s.backers[0], &(30 * U));
    assert_eq!(c.solvency().owed, 30 * U);
    check(&c);
    s.at(s.terms.fund_deadline);
    c.refund(&s.backers[0]);
    assert_eq!(c.solvency().owed, 0);
    check(&c);
}

#[test]
fn storage_life_is_extended_on_writes_and_by_anyone() {
    let s = Setup::new();
    let c = s.deploy();
    let ttl = || {
        s.e.as_contract(&c.address, || s.e.storage().instance().get_ttl())
    };
    let first = ttl();
    assert!(first >= 432_000);
    c.extend();
    assert!(ttl() >= 432_000);
    c.deposit(&s.backers[0], &U);
    let key = crate::Key::Backer(s.backers[0].clone());
    let b_ttl =
        s.e.as_contract(&c.address, || s.e.storage().persistent().get_ttl(&key));
    assert!(b_ttl >= 432_000);
}

#[test]
fn each_action_emits_its_event() {
    let s = Setup::new();
    let c = s.deploy();
    c.deposit(&s.backers[0], &U);
    assert_eq!(
        s.e.events()
            .all()
            .filter_by_contract(&c.address)
            .events()
            .len(),
        1
    );
    c.pause(&s.terms.pauser);
    assert_eq!(
        s.e.events()
            .all()
            .filter_by_contract(&c.address)
            .events()
            .len(),
        1
    );
}
