use super::*;
use crate::Error;

/// A funded case: target reached, escrow funded by a team signer.
fn funded() -> (Setup, Escrow, Address) {
    let mut s = Setup::new();
    let esc = s.with_escrow();
    let id = s.deploy().address.clone();
    let c = CaseFundingClient::new(&s.e, &id);
    s.fill(&c);
    c.fund_escrow(&s.team0(), &esc.props);
    (s, esc, id)
}

#[test]
fn funding_moves_exactly_the_target_into_the_escrow() {
    let (s, esc, id) = funded();
    let c = CaseFundingClient::new(&s.e, &id);
    assert_eq!(s.tok().balance(&esc.id), 100 * U);
    assert_eq!(s.tok().balance(&id), 0);
    assert!(c.state().funded);
    assert_eq!(c.state().booked, 0);
}

#[test]
fn funding_before_the_target_refused() {
    let mut s = Setup::new();
    let esc = s.with_escrow();
    let c = s.deploy();
    c.deposit(&s.backers[0], &(50 * U));
    assert_eq!(
        err(c.try_fund_escrow(&s.team0(), &esc.props)),
        Error::NotFundable
    );
}

#[test]
fn funding_by_a_non_signer_refused() {
    let mut s = Setup::new();
    let esc = s.with_escrow();
    let c = s.deploy();
    s.fill(&c);
    assert_eq!(
        err(c.try_fund_escrow(&s.backers[0], &esc.props)),
        Error::NotSigner
    );
}

#[test]
fn funding_against_changed_escrow_terms_refused() {
    let mut s = Setup::new();
    let esc = s.with_escrow();
    let c = s.deploy();
    s.fill(&c);
    // A receiver changed: Trustless Work refuses because the stored escrow differs.
    let mut changed = esc.props.clone();
    let mut m = changed.milestones.get(0).unwrap();
    m.receiver = s.outsider.clone();
    changed.milestones.set(0, m);
    assert!(c.try_fund_escrow(&s.team0(), &changed).is_err());
    // A different token is refused by this contract before it calls the escrow.
    let mut other = esc.props.clone();
    other.trustline.address = s.outsider.clone();
    assert_eq!(
        err(c.try_fund_escrow(&s.team0(), &other)),
        Error::EscrowMismatch
    );
    assert!(!c.state().funded);
    assert_eq!(s.tok().balance(&c.address), 100 * U);
}

#[test]
fn second_funding_refused() {
    let (s, esc, id) = funded();
    let c = CaseFundingClient::new(&s.e, &id);
    assert_eq!(
        err(c.try_fund_escrow(&s.team0(), &esc.props)),
        Error::NotFundable
    );
}

#[test]
fn refund_after_funding_refused() {
    let (s, _esc, id) = funded();
    let c = CaseFundingClient::new(&s.e, &id);
    s.at(s.terms.end_date + 1);
    assert_eq!(err(c.try_refund(&s.backers[0])), Error::RefundNotOpen);
}

#[test]
fn matched_refund_credited_to_the_base_unit() {
    let (s, esc, id) = funded();
    let c = CaseFundingClient::new(&s.e, &id);
    esc.refund_step(&s.e, &s, 0, &id);
    // 30 less 0.3% = 29.91
    assert_eq!(s.tok().balance(&id), 29_910_000 * 10);
    assert_eq!(c.record_refund(&s.team0(), &0), 299_100_000);
    assert_eq!(c.state().credited, 299_100_000);
    assert_eq!(c.step_credit(&0), Some(299_100_000));
}

#[test]
fn step_recorded_twice_refused() {
    let (s, esc, id) = funded();
    let c = CaseFundingClient::new(&s.e, &id);
    esc.refund_step(&s.e, &s, 0, &id);
    c.record_refund(&s.team0(), &0);
    assert_eq!(
        err(c.try_record_refund(&s.team0(), &0)),
        Error::AlreadyRecorded
    );
}

#[test]
fn unresolved_step_refused() {
    let (s, esc, id) = funded();
    let c = CaseFundingClient::new(&s.e, &id);
    assert_eq!(
        err(c.try_record_refund(&s.team0(), &1)),
        Error::StepNotResolved
    );
    // Disputed but not yet resolved: still refused.
    esc.client(&s.e).dispute_milestones(
        &s.team0(),
        &vec![&s.e, 1u32],
        &String::from_str(&s.e, "late"),
    );
    assert_eq!(
        err(c.try_record_refund(&s.team0(), &1)),
        Error::StepNotResolved
    );
    assert_eq!(err(c.try_record_refund(&s.team0(), &7)), Error::NoSuchStep);
}

#[test]
fn released_step_refused() {
    let (s, esc, id) = funded();
    let c = CaseFundingClient::new(&s.e, &id);
    esc.release_step(&s.e, &s, 1);
    assert_eq!(
        err(c.try_record_refund(&s.team0(), &1)),
        Error::StepReleased
    );
}

#[test]
fn transfer_matching_no_step_never_credited() {
    let (s, esc, id) = funded();
    let c = CaseFundingClient::new(&s.e, &id);
    s.tok().transfer(&s.outsider, &id, &(50 * U));
    esc.refund_step(&s.e, &s, 0, &id);
    // Only the step's 29.91 is credited, never the stray 50.
    assert_eq!(c.record_refund(&s.team0(), &0), 299_100_000);
    assert_eq!(c.state().booked, 299_100_000);
}

#[test]
fn refund_recording_by_a_non_signer_refused() {
    let (s, esc, id) = funded();
    let c = CaseFundingClient::new(&s.e, &id);
    esc.refund_step(&s.e, &s, 0, &id);
    assert_eq!(err(c.try_record_refund(&s.outsider, &0)), Error::NotSigner);
}

#[test]
fn partial_resolution_refused_by_the_escrow() {
    // Measured: Trustless Work refuses a resolution that pays out less than the
    // whole step, so nothing of a step is left behind in the escrow.
    let (s, esc, id) = funded();
    let tw = esc.client(&s.e);
    tw.dispute_milestones(
        &s.team0(),
        &vec![&s.e, 0u32],
        &String::from_str(&s.e, "missed"),
    );
    let r = tw.try_resolve_dispute(
        &esc.resolver,
        &esc.tw_fee,
        &vec![&s.e, 0u32],
        &soroban_sdk::map![&s.e, (id.clone(), 20 * U)],
    );
    assert!(r.is_err());
}

#[test]
fn sweep_of_money_that_was_never_a_step_not_credited() {
    let (s, esc, id) = funded();
    let c = CaseFundingClient::new(&s.e, &id);
    // Someone sends 10 straight to the escrow; every step is then processed.
    s.tok().transfer(&s.outsider, &esc.id, &(10 * U));
    esc.refund_step(&s.e, &s, 0, &id);
    esc.release_step(&s.e, &s, 1);
    esc.refund_step(&s.e, &s, 2, &id);
    esc.client(&s.e).withdraw_remaining_funds(
        &esc.resolver,
        &esc.tw_fee,
        &soroban_sdk::map![&s.e, (id.clone(), 10 * U)],
    );
    assert_eq!(c.record_refund(&s.team0(), &0), 299_100_000);
    assert_eq!(c.record_refund(&s.team0(), &2), 398_800_000);
    assert_eq!(err(c.try_record_sweep(&s.team0())), Error::NothingToCredit);
    assert_eq!(c.state().credited, 299_100_000 + 398_800_000);
}

#[test]
fn sweep_before_funding_refused() {
    let mut s = Setup::new();
    s.with_escrow();
    let c = s.deploy();
    assert_eq!(err(c.try_record_sweep(&s.team0())), Error::NotFunded);
}

/// Funding an escrow built with `change` is refused with EscrowMismatch, and no
/// money moves.
fn refused_if(change: impl Fn(&Setup, &mut tw::Escrow)) {
    let mut s = Setup::new();
    let s2 = Setup {
        e: s.e.clone(),
        token: s.token.clone(),
        terms: s.terms.clone(),
        backers: s.backers.clone(),
        outsider: s.outsider.clone(),
    };
    let esc = s.with_escrow_where(|x| change(&s2, x));
    let c = s.deploy();
    s.fill(&c);
    assert_eq!(
        err(c.try_fund_escrow(&s.team0(), &esc.props)),
        Error::EscrowMismatch
    );
    assert_eq!(s.tok().balance(&c.address), 100 * U);
}

#[test]
fn escrow_with_a_team_release_signer_refused() {
    refused_if(|s, x| x.roles.release_signers = vec![&s.e, s.terms.outside.clone(), s.team0()]);
}

#[test]
fn escrow_with_other_approvers_refused() {
    refused_if(|s, x| {
        x.roles.approvers = vec![
            &s.e,
            s.outsider.clone(),
            s.team0(),
            s.terms.team.get(1).unwrap(),
        ]
    });
}

#[test]
fn escrow_with_another_dispute_resolver_refused() {
    refused_if(|s, x| x.roles.dispute_resolvers = vec![&s.e, s.outsider.clone()]);
}

#[test]
fn escrow_with_another_admin_refused() {
    refused_if(|s, x| x.roles.admin = s.outsider.clone());
}

#[test]
fn escrow_with_a_step_paid_to_someone_else_refused() {
    refused_if(|s, x| {
        let mut m = x.milestones.get(2).unwrap();
        m.receiver = s.outsider.clone();
        x.milestones.set(2, m);
    });
}

#[test]
fn escrow_with_another_service_provider_refused() {
    refused_if(|s, x| x.roles.service_providers = vec![&s.e, s.outsider.clone()]);
}
