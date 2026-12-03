use super::*;
use crate::Error;

#[test]
fn deposits_add_up_and_move_tokens() {
    let s = Setup::new();
    let c = s.deploy();
    c.deposit(&s.backers[0], &(30 * U));
    c.deposit(&s.backers[1], &(20 * U));
    c.deposit(&s.backers[0], &(10 * U));
    assert_eq!(c.backer(&s.backers[0]).deposit, 40 * U);
    assert_eq!(c.state().total, 60 * U);
    assert_eq!(s.tok().balance(&c.address), 60 * U);
}

#[test]
fn deposit_over_the_target_refused() {
    let s = Setup::new();
    let c = s.deploy();
    c.deposit(&s.backers[0], &(90 * U));
    assert_eq!(
        err(c.try_deposit(&s.backers[1], &(11 * U))),
        Error::OverTarget
    );
}

#[test]
fn deposit_by_address_not_approved_refused() {
    let s = Setup::new();
    let c = s.deploy();
    assert_eq!(err(c.try_deposit(&s.outsider, &U)), Error::NotBacker);
}

#[test]
fn deposit_after_the_deadline_refused() {
    let s = Setup::new();
    let c = s.deploy();
    s.at(s.terms.fund_deadline);
    assert_eq!(err(c.try_deposit(&s.backers[0], &U)), Error::DepositsClosed);
}

#[test]
fn zero_deposit_refused() {
    let s = Setup::new();
    let c = s.deploy();
    assert_eq!(err(c.try_deposit(&s.backers[0], &0)), Error::BadAmount);
}

#[test]
fn missed_target_refunds_in_full() {
    let s = Setup::new();
    let c = s.deploy();
    c.deposit(&s.backers[0], &(30 * U));
    c.deposit(&s.backers[1], &(20 * U));
    s.at(s.terms.fund_deadline);
    assert_eq!(c.refund(&s.backers[0]), 30 * U);
    assert_eq!(c.refund(&s.backers[1]), 20 * U);
    assert_eq!(s.tok().balance(&s.backers[0]), 1_000 * U);
    assert_eq!(s.tok().balance(&c.address), 0);
    assert_eq!(c.state().booked, 0);
}

#[test]
fn refund_before_the_deadline_refused() {
    let s = Setup::new();
    let c = s.deploy();
    c.deposit(&s.backers[0], &(30 * U));
    assert_eq!(err(c.try_refund(&s.backers[0])), Error::RefundNotOpen);
}

#[test]
fn refund_when_target_reached_refused() {
    let s = Setup::new();
    let c = s.deploy();
    c.deposit(&s.backers[0], &(60 * U));
    c.deposit(&s.backers[1], &(40 * U));
    s.at(s.terms.fund_deadline);
    assert_eq!(err(c.try_refund(&s.backers[0])), Error::RefundNotOpen);
}

#[test]
fn double_refund_refused() {
    let s = Setup::new();
    let c = s.deploy();
    c.deposit(&s.backers[0], &(30 * U));
    s.at(s.terms.fund_deadline);
    c.refund(&s.backers[0]);
    assert_eq!(err(c.try_refund(&s.backers[0])), Error::NothingOwed);
}

#[test]
fn stray_transfer_never_credited() {
    let s = Setup::new();
    let c = s.deploy();
    c.deposit(&s.backers[0], &(30 * U));
    s.tok().transfer(&s.outsider, &c.address, &(50 * U));
    assert_eq!(c.state().total, 30 * U);
    assert_eq!(c.state().booked, 30 * U);
    assert_eq!(
        err(c.try_deposit(&s.backers[1], &(71 * U))),
        Error::OverTarget
    );
    s.at(s.terms.fund_deadline);
    assert_eq!(c.refund(&s.backers[0]), 30 * U);
    assert_eq!(err(c.try_refund(&s.outsider)), Error::NothingOwed);
}
