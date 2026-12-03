use super::*;
use crate::{Error, Outcome};

#[test]
fn won_case_repays_backers_in_proportion() {
    let (s, _esc, id) = funded();
    let c = CaseFundingClient::new(&s.e, &id);
    decide(&s, &c, Outcome::Won);
    c.pay_in(&(100 * U));
    assert_eq!(c.claim(&s.backers[0]), 50 * U);
    assert_eq!(c.claim(&s.backers[1]), 30 * U);
    assert_eq!(c.claim(&s.backers[2]), 20 * U);
    assert_eq!(s.tok().balance(&id), 0);
    assert_eq!(c.state().booked, 0);
}

#[test]
fn double_claim_refused() {
    let (s, _esc, id) = funded();
    let c = CaseFundingClient::new(&s.e, &id);
    decide(&s, &c, Outcome::Won);
    c.pay_in(&(100 * U));
    c.claim(&s.backers[0]);
    assert_eq!(err(c.try_claim(&s.backers[0])), Error::NothingOwed);
}

#[test]
fn claim_after_a_refund_refused() {
    let s = Setup::new();
    let c = s.deploy();
    c.deposit(&s.backers[0], &(30 * U));
    s.at(s.terms.fund_deadline);
    c.refund(&s.backers[0]);
    assert_eq!(err(c.try_claim(&s.backers[0])), Error::NotFunded);
}

#[test]
fn claim_by_a_non_backer_refused() {
    let (s, _esc, id) = funded();
    let c = CaseFundingClient::new(&s.e, &id);
    decide(&s, &c, Outcome::Won);
    c.pay_in(&(100 * U));
    assert_eq!(err(c.try_claim(&s.outsider)), Error::NothingOwed);
}

#[test]
fn later_pay_ins_shared_the_same_way() {
    let (s, _esc, id) = funded();
    let c = CaseFundingClient::new(&s.e, &id);
    decide(&s, &c, Outcome::Settled);
    c.pay_in(&(40 * U));
    assert_eq!(c.claim(&s.backers[0]), 20 * U);
    c.pay_in(&(60 * U));
    assert_eq!(c.claim(&s.backers[0]), 30 * U);
    assert_eq!(c.claim(&s.backers[1]), 30 * U);
    assert_eq!(c.claim(&s.backers[2]), 20 * U);
}

#[test]
fn pay_in_above_the_backers_part_refused() {
    let (s, _esc, id) = funded();
    let c = CaseFundingClient::new(&s.e, &id);
    decide(&s, &c, Outcome::Won);
    c.pay_in(&(70 * U));
    assert_eq!(err(c.try_pay_in(&(31 * U))), Error::OverBackersPart);
}

#[test]
fn no_pay_in_on_a_lost_case() {
    let (s, _esc, id) = funded();
    let c = CaseFundingClient::new(&s.e, &id);
    decide(&s, &c, Outcome::Lost);
    assert_eq!(err(c.try_pay_in(&U)), Error::NoRecovery);
}

#[test]
fn lost_case_returns_credited_refunds_in_proportion() {
    let (s, esc, id) = funded();
    let c = CaseFundingClient::new(&s.e, &id);
    esc.release_step(&s.e, &s, 0);
    esc.refund_step(&s.e, &s, 1, &id);
    esc.refund_step(&s.e, &s, 2, &id);
    let credited = c.record_refund(&s.team0(), &1) + c.record_refund(&s.team0(), &2);
    decide(&s, &c, Outcome::Lost);
    let paid = c.claim(&s.backers[0]) + c.claim(&s.backers[1]) + c.claim(&s.backers[2]);
    assert_eq!(paid, credited);
    assert_eq!(c.claimable(&s.backers[0]), 0);
}

#[test]
fn missed_end_date_lets_backers_claim_what_is_left() {
    let (s, esc, id) = funded();
    let c = CaseFundingClient::new(&s.e, &id);
    esc.refund_step(&s.e, &s, 2, &id);
    c.record_refund(&s.team0(), &2);
    assert_eq!(err(c.try_claim(&s.backers[0])), Error::ClaimsNotOpen);
    s.at(s.terms.end_date);
    assert_eq!(c.claim(&s.backers[0]), 398_800_000 / 2);
}

#[test]
fn rounding_never_pays_out_more_than_is_held() {
    let mut s = Setup::new();
    s.with_escrow();
    let id = s.deploy().address.clone();
    let c = CaseFundingClient::new(&s.e, &id);
    c.deposit(&s.backers[0], &(33 * U));
    c.deposit(&s.backers[1], &(33 * U));
    c.deposit(&s.backers[2], &(34 * U));
    let esc_props = {
        let t = tw::Client::new(&s.e, &s.terms.escrow);
        t.get_escrow()
    };
    c.fund_escrow(&s.team0(), &esc_props);
    decide(&s, &c, Outcome::Won);
    c.pay_in(&7);
    let paid = c.claim(&s.backers[0]) + c.claim(&s.backers[1]) + c.claim(&s.backers[2]);
    assert!(paid <= 7);
    assert!(s.tok().balance(&id) >= 0);
    assert_eq!(c.state().booked, s.tok().balance(&id));
}

#[test]
fn recovery_larger_than_deposits_paid_correctly_unit_test_only() {
    let mut s = Setup::new();
    s.terms.backers_part = 1_000 * U;
    let esc = s.with_escrow();
    let id = s.deploy().address.clone();
    let c = CaseFundingClient::new(&s.e, &id);
    s.fill(&c);
    c.fund_escrow(&s.team0(), &esc.props);
    decide(&s, &c, Outcome::Won);
    c.pay_in(&(1_000 * U));
    assert_eq!(c.claim(&s.backers[0]), 500 * U);
    assert_eq!(c.claim(&s.backers[2]), 200 * U);
}
