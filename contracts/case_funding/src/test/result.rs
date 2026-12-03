use super::*;
use crate::{Error, Outcome, RESULT_WAIT};

#[test]
fn one_approval_is_not_enough() {
    let (s, _esc, id) = funded();
    let c = CaseFundingClient::new(&s.e, &id);
    c.approve_result(&s.terms.outside, &Outcome::Won);
    assert_eq!(c.pending_result().unwrap().final_at, 0);
    s.at(START + 30 * DAY);
    assert_eq!(c.result(), None);
}

#[test]
fn two_team_approvals_do_not_decide() {
    let (s, _esc, id) = funded();
    let c = CaseFundingClient::new(&s.e, &id);
    c.approve_result(&s.team0(), &Outcome::Won);
    c.approve_result(&s.terms.team.get(1).unwrap(), &Outcome::Won);
    assert_eq!(c.pending_result().unwrap().final_at, 0);
    s.at(START + 30 * DAY);
    assert_eq!(c.result(), None);
    // An outside key completes it.
    c.approve_result(&s.terms.backup, &Outcome::Won);
    s.at(START + 31 * DAY);
    assert_eq!(c.result(), Some(Outcome::Won));
}

#[test]
fn result_final_only_after_24_hours() {
    let (s, _esc, id) = funded();
    let c = CaseFundingClient::new(&s.e, &id);
    c.approve_result(&s.team0(), &Outcome::Settled);
    c.approve_result(&s.terms.outside, &Outcome::Settled);
    let at = c.pending_result().unwrap().final_at;
    assert_eq!(at, START + RESULT_WAIT);
    s.at(at - 1);
    assert_eq!(c.result(), None);
    assert_eq!(err(c.try_pay_in(&(10 * U))), Error::NotFinal);
    assert_eq!(err(c.try_claim(&s.backers[0])), Error::ClaimsNotOpen);
    s.at(at);
    assert_eq!(c.result(), Some(Outcome::Settled));
}

#[test]
fn result_recorded_twice_refused() {
    let (s, _esc, id) = funded();
    let c = CaseFundingClient::new(&s.e, &id);
    decide(&s, &c, Outcome::Won);
    let t1 = s.terms.team.get(1).unwrap();
    assert_eq!(
        err(c.try_approve_result(&t1, &Outcome::Won)),
        Error::ResultDecided
    );
    assert_eq!(
        err(c.try_approve_result(&t1, &Outcome::Lost)),
        Error::ResultDecided
    );
}

#[test]
fn same_signer_twice_and_mixed_outcomes_refused() {
    let (s, _esc, id) = funded();
    let c = CaseFundingClient::new(&s.e, &id);
    c.approve_result(&s.team0(), &Outcome::Won);
    assert_eq!(
        err(c.try_approve_result(&s.team0(), &Outcome::Won)),
        Error::AlreadyApproved
    );
    assert_eq!(
        err(c.try_approve_result(&s.terms.outside, &Outcome::Lost)),
        Error::OutcomeMismatch
    );
}

#[test]
fn result_by_non_signer_or_before_funding_refused() {
    let (s, _esc, id) = funded();
    let c = CaseFundingClient::new(&s.e, &id);
    assert_eq!(
        err(c.try_approve_result(&s.backers[0], &Outcome::Won)),
        Error::NotSigner
    );
    let mut s2 = Setup::new();
    s2.with_escrow();
    let c2 = s2.deploy();
    assert_eq!(
        err(c2.try_approve_result(&s2.team0(), &Outcome::Won)),
        Error::NotFunded
    );
}

#[test]
fn outside_key_cancels_inside_the_wait() {
    let (s, _esc, id) = funded();
    let c = CaseFundingClient::new(&s.e, &id);
    c.approve_result(&s.team0(), &Outcome::Won);
    c.approve_result(&s.terms.outside, &Outcome::Won);
    s.at(START + RESULT_WAIT - 10);
    c.cancel_result(&s.terms.backup);
    assert_eq!(c.pending_result(), None);
    s.at(START + 2 * RESULT_WAIT);
    assert_eq!(c.result(), None);
    // A fresh result can then be approved.
    c.approve_result(&s.team0(), &Outcome::Lost);
    assert_eq!(c.pending_result().unwrap().outcome, Outcome::Lost);
}

#[test]
fn team_key_cannot_cancel() {
    let (s, _esc, id) = funded();
    let c = CaseFundingClient::new(&s.e, &id);
    c.approve_result(&s.team0(), &Outcome::Won);
    c.approve_result(&s.terms.outside, &Outcome::Won);
    assert_eq!(err(c.try_cancel_result(&s.team0())), Error::NotCanceller);
}

#[test]
fn cancel_after_the_wait_refused() {
    let (s, _esc, id) = funded();
    let c = CaseFundingClient::new(&s.e, &id);
    decide(&s, &c, Outcome::Won);
    assert_eq!(err(c.try_cancel_result(&s.terms.outside)), Error::WaitOver);
    assert_eq!(c.result(), Some(Outcome::Won));
}
