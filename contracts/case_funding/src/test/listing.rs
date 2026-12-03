use super::*;
use crate::{Error, MAX_CAP};

/// Deploying with these terms must fail with contract error `want`.
fn refused(s: &Setup, want: Error) {
    let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        s.deploy();
    }));
    let p = r.expect_err("listing should be refused");
    let msg = p
        .downcast_ref::<std::string::String>()
        .cloned()
        .or_else(|| {
            p.downcast_ref::<&str>()
                .map(|m| std::string::String::from(*m))
        })
        .unwrap_or_default();
    let code = std::format!("Error(Contract, #{})", want as u32);
    assert!(msg.contains(&code), "expected {code}, got: {msg}");
}

#[test]
fn listing_keeps_terms_and_starts_empty() {
    let s = Setup::new();
    let c = s.deploy();
    assert_eq!(c.version(), crate::VERSION);
    assert_eq!(c.terms(), s.terms);
    assert_eq!(c.state().total, 0);
}

#[test]
fn cap_above_10000_test_usdc_refused() {
    let mut s = Setup::new();
    s.terms.cap = MAX_CAP + 1;
    refused(&s, Error::CapTooHigh);
}

#[test]
fn fee_other_than_zero_refused() {
    let mut s = Setup::new();
    s.terms.fee_bps = 1;
    refused(&s, Error::FeeNotZero);
}

#[test]
fn target_above_cap_refused() {
    let mut s = Setup::new();
    s.terms.cap = 50 * U;
    refused(&s, Error::BadTerms);
}

#[test]
fn deadlines_out_of_order_refused() {
    let mut s = Setup::new();
    s.terms.end_date = s.terms.fund_deadline;
    refused(&s, Error::BadTerms);
}

#[test]
fn team_member_as_outside_signer_refused() {
    let mut s = Setup::new();
    s.terms.outside = s.terms.team.get(0).unwrap();
    refused(&s, Error::BadTerms);
}

#[test]
fn duplicate_backer_refused() {
    let mut s = Setup::new();
    let b = s.backers[0].clone();
    s.terms.backers.push_back(b);
    refused(&s, Error::BadTerms);
}
