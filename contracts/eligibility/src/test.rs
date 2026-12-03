#![cfg(test)]
extern crate std;

use super::*;
use ed25519_dalek::{Signer, SigningKey};
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    vec, Bytes, Env,
};

const NOW: u64 = 1_800_000_000;
const D: u64 = 86_400;

struct T {
    e: Env,
    c: EligibilityClient<'static>,
    key: SigningKey,
    admin: Address,
    revoker: Address,
    depositor: Address,
}

fn account(e: &Env) -> Address {
    // A real classic account in the test ledger (an asset issuer account).
    e.register_stellar_asset_contract_v2(Address::generate(e))
        .issuer()
        .address()
}

fn b32(e: &Env, n: u8) -> BytesN<32> {
    BytesN::from_array(e, &[n; 32])
}

fn setup_with(cfg: impl Fn(&Env) -> Config) -> T {
    let e = Env::default();
    e.mock_all_auths();
    e.ledger().with_mut(|l| l.timestamp = NOW);
    let key = SigningKey::from_bytes(&[7u8; 32]);
    let admin = Address::generate(&e);
    let revoker = Address::generate(&e);
    let checker = BytesN::from_array(&e, &key.verifying_key().to_bytes());
    let config = cfg(&e);
    let id = e.register(
        Eligibility,
        (admin.clone(), revoker.clone(), checker, config),
    );
    let c = EligibilityClient::new(&e, &id);
    let depositor = Address::generate(&e);
    c.set_consumer(&depositor, &true);
    T {
        e,
        c,
        key,
        admin,
        revoker,
        depositor,
    }
}

fn setup() -> T {
    setup_with(|e| Config {
        max_ttl: 90 * D,
        person_cap: 10_000,
        daily_new: 5,
        wallets: vec![e],
    })
}

fn record(t: &T, backer: &Address, holder: u8, cap: i128, nonce: u8) -> Record {
    Record {
        network: t.e.ledger().network_id(),
        registry: t.c.address.clone(),
        backer: backer.clone(),
        holder: b32(&t.e, holder),
        tier: 2,
        cap,
        signers: b32(&t.e, 0xaa),
        issued_at: NOW,
        expiry: NOW + 90 * D,
        nonce: b32(&t.e, nonce),
        decision: b32(&t.e, 0xdd),
    }
}

fn sign_with(e: &Env, key: &SigningKey, r: &Record) -> BytesN<64> {
    let msg: Bytes = r.clone().to_xdr(e);
    let mut buf = std::vec::Vec::new();
    for b in msg.iter() {
        buf.push(b);
    }
    BytesN::from_array(e, &key.sign(&buf).to_bytes())
}

fn sign(t: &T, r: &Record) -> BytesN<64> {
    sign_with(&t.e, &t.key, r)
}

fn approve(t: &T, backer: &Address, holder: u8, cap: i128, nonce: u8) {
    let r = record(t, backer, holder, cap, nonce);
    t.c.register(&r, &sign(t, &r));
}

fn code<T2>(r: Result<T2, Result<soroban_sdk::Error, soroban_sdk::InvokeError>>) -> u32 {
    match r {
        Err(Ok(e)) => e.get_code(),
        _ => panic!("expected a contract error"),
    }
}

// ---------- the happy path ----------

#[test]
fn approve_then_consume() {
    let t = setup();
    let w = account(&t.e);
    approve(&t, &w, 1, 1_000, 1);
    assert_eq!(t.c.status(&w), Status::Approved);
    assert_eq!(t.c.consume(&t.depositor, &w, &400), 2);
    assert_eq!(t.c.approval(&w).unwrap().used, 400);
    assert_eq!(t.c.holder_used(&b32(&t.e, 1)), 400);
}

#[test]
fn register_needs_the_backer_to_sign() {
    let t = setup();
    let w = account(&t.e);
    approve(&t, &w, 1, 1_000, 1);
    let auths = t.e.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, w);
}

#[test]
fn someone_else_cannot_use_a_record() {
    // With no signatures mocked, submitting another wallet's record fails at require_auth.
    let t = setup();
    let w = account(&t.e);
    let r = record(&t, &w, 1, 1_000, 1);
    let s = sign(&t, &r);
    t.e.set_auths(&[]);
    assert!(t.c.try_register(&r, &s).is_err());
}

#[test]
fn consume_needs_the_consumer_to_sign() {
    let t = setup();
    let w = account(&t.e);
    approve(&t, &w, 1, 1_000, 1);
    t.e.set_auths(&[]);
    assert!(t.c.try_consume(&t.depositor, &w, &1).is_err());
}

// ---------- forged, altered or replayed records ----------

#[test]
#[should_panic]
fn wrong_key_refused() {
    let t = setup();
    let w = account(&t.e);
    let r = record(&t, &w, 1, 1_000, 1);
    let other = SigningKey::from_bytes(&[9u8; 32]);
    t.c.register(&r, &sign_with(&t.e, &other, &r));
}

#[test]
#[should_panic]
fn altered_cap_refused() {
    let t = setup();
    let w = account(&t.e);
    let r = record(&t, &w, 1, 1_000, 1);
    let s = sign(&t, &r);
    let mut r2 = r.clone();
    r2.cap = 10_000;
    t.c.register(&r2, &s);
}

#[test]
#[should_panic]
fn altered_backer_refused() {
    let t = setup();
    let w = account(&t.e);
    let thief = account(&t.e);
    let r = record(&t, &w, 1, 1_000, 1);
    let s = sign(&t, &r);
    let mut r2 = r.clone();
    r2.backer = thief;
    t.c.register(&r2, &s);
}

#[test]
fn nonce_used_once() {
    let t = setup();
    let w = account(&t.e);
    let r = record(&t, &w, 1, 1_000, 1);
    let s = sign(&t, &r);
    t.c.register(&r, &s);
    assert_eq!(code(t.c.try_register(&r, &s)), Error::NonceUsed as u32);
}

#[test]
fn other_network_refused() {
    let t = setup();
    let w = account(&t.e);
    let mut r = record(&t, &w, 1, 1_000, 1);
    r.network = b32(&t.e, 0x55);
    let s = sign(&t, &r);
    assert_eq!(code(t.c.try_register(&r, &s)), Error::WrongNetwork as u32);
}

#[test]
fn other_registry_refused() {
    let t = setup();
    let w = account(&t.e);
    let mut r = record(&t, &w, 1, 1_000, 1);
    r.registry = Address::generate(&t.e);
    let s = sign(&t, &r);
    assert_eq!(code(t.c.try_register(&r, &s)), Error::WrongRegistry as u32);
}

// ---------- time ----------

#[test]
fn expired_record_refused() {
    let t = setup();
    let w = account(&t.e);
    let mut r = record(&t, &w, 1, 1_000, 1);
    r.issued_at = NOW - 10 * D;
    r.expiry = NOW;
    let s = sign(&t, &r);
    assert_eq!(code(t.c.try_register(&r, &s)), Error::Expired as u32);
}

#[test]
fn future_record_refused() {
    let t = setup();
    let w = account(&t.e);
    let mut r = record(&t, &w, 1, 1_000, 1);
    r.issued_at = NOW + 1;
    let s = sign(&t, &r);
    assert_eq!(code(t.c.try_register(&r, &s)), Error::NotYetValid as u32);
}

#[test]
fn record_longer_than_max_ttl_refused() {
    // A stolen checker key still cannot issue a ten-year approval.
    let t = setup();
    let w = account(&t.e);
    let mut r = record(&t, &w, 1, 1_000, 1);
    r.expiry = NOW + 91 * D;
    let s = sign(&t, &r);
    assert_eq!(code(t.c.try_register(&r, &s)), Error::TooLong as u32);
}

#[test]
fn approval_lapses_but_stays_readable() {
    let t = setup();
    let w = account(&t.e);
    approve(&t, &w, 1, 1_000, 1);
    t.e.ledger().with_mut(|l| l.timestamp = NOW + 90 * D);
    assert_eq!(t.c.status(&w), Status::Lapsed);
    assert_eq!(
        code(t.c.try_consume(&t.depositor, &w, &1)),
        Error::Expired as u32
    );
    assert!(!t.c.is_held(&w)); // a lapsed backer is never held: refunds and claims go on
}

#[test]
fn renewal_keeps_what_was_used() {
    let t = setup();
    let w = account(&t.e);
    approve(&t, &w, 1, 1_000, 1);
    t.c.consume(&t.depositor, &w, &700);
    t.e.ledger().with_mut(|l| l.timestamp = NOW + 100 * D);
    let mut r = record(&t, &w, 1, 1_000, 2);
    r.issued_at = NOW + 100 * D;
    r.expiry = NOW + 150 * D;
    t.c.register(&r, &sign(&t, &r));
    assert_eq!(t.c.approval(&w).unwrap().used, 700);
    assert_eq!(
        code(t.c.try_consume(&t.depositor, &w, &301)),
        Error::OverCap as u32
    );
}

// ---------- caps ----------

#[test]
fn wallet_cap() {
    let t = setup();
    let w = account(&t.e);
    approve(&t, &w, 1, 1_000, 1);
    t.c.consume(&t.depositor, &w, &1_000);
    assert_eq!(
        code(t.c.try_consume(&t.depositor, &w, &1)),
        Error::OverCap as u32
    );
}

#[test]
fn record_cap_above_person_cap_refused() {
    let t = setup();
    let w = account(&t.e);
    let r = record(&t, &w, 1, 10_001, 1);
    let s = sign(&t, &r);
    assert_eq!(code(t.c.try_register(&r, &s)), Error::BadCap as u32);
}

#[test]
fn person_cap_across_wallets() {
    // One person, two wallets, each approved for the full person cap: together still capped.
    let t = setup();
    let a = account(&t.e);
    let b = account(&t.e);
    approve(&t, &a, 1, 10_000, 1);
    approve(&t, &b, 1, 10_000, 2);
    t.c.consume(&t.depositor, &a, &6_000);
    assert_eq!(
        code(t.c.try_consume(&t.depositor, &b, &4_001)),
        Error::OverPersonCap as u32
    );
    t.c.consume(&t.depositor, &b, &4_000);
}

#[test]
fn bad_amounts_refused() {
    let t = setup();
    let w = account(&t.e);
    approve(&t, &w, 1, 1_000, 1);
    assert_eq!(
        code(t.c.try_consume(&t.depositor, &w, &0)),
        Error::BadAmount as u32
    );
    assert_eq!(
        code(t.c.try_consume(&t.depositor, &w, &-5)),
        Error::BadAmount as u32
    );
}

#[test]
fn bad_tier_refused() {
    let t = setup();
    let w = account(&t.e);
    let mut r = record(&t, &w, 1, 1_000, 1);
    r.tier = 9;
    let s = sign(&t, &r);
    assert_eq!(code(t.c.try_register(&r, &s)), Error::BadTier as u32);
}

#[test]
fn daily_limit_on_new_wallets() {
    let t = setup_with(|e| Config {
        max_ttl: 90 * D,
        person_cap: 10_000,
        daily_new: 2,
        wallets: vec![e],
    });
    for i in 0..2u8 {
        let w = account(&t.e);
        approve(&t, &w, 10 + i, 100, 20 + i);
    }
    let w = account(&t.e);
    let r = record(&t, &w, 30, 100, 30);
    let s = sign(&t, &r);
    assert_eq!(code(t.c.try_register(&r, &s)), Error::DailyLimit as u32);
    t.e.ledger().with_mut(|l| l.timestamp = NOW + D);
    let mut r = record(&t, &w, 30, 100, 31);
    r.issued_at = NOW + D;
    t.c.register(&r, &sign(&t, &r));
}

// ---------- wallets ----------

#[test]
fn wallet_stays_with_its_first_holder() {
    let t = setup();
    let w = account(&t.e);
    approve(&t, &w, 1, 1_000, 1);
    let r = record(&t, &w, 2, 1_000, 2);
    let s = sign(&t, &r);
    assert_eq!(code(t.c.try_register(&r, &s)), Error::OtherHolder as u32);
}

#[test]
fn unknown_contract_wallet_refused() {
    // A contract address whose code is not on the accepted list (here: none deployed).
    let t = setup();
    let w = Address::generate(&t.e);
    let r = record(&t, &w, 1, 1_000, 1);
    let s = sign(&t, &r);
    assert_eq!(code(t.c.try_register(&r, &s)), Error::WalletType as u32);
}

#[test]
fn asset_contract_refused_as_wallet() {
    let t = setup();
    let sac =
        t.e.register_stellar_asset_contract_v2(Address::generate(&t.e))
            .address();
    let r = record(&t, &sac, 1, 1_000, 1);
    let s = sign(&t, &r);
    assert_eq!(code(t.c.try_register(&r, &s)), Error::WalletType as u32);
}

// ---------- consumers ----------

#[test]
fn only_accepted_consumers() {
    let t = setup();
    let w = account(&t.e);
    approve(&t, &w, 1, 1_000, 1);
    let stranger = Address::generate(&t.e);
    assert_eq!(
        code(t.c.try_consume(&stranger, &w, &1)),
        Error::NotConsumer as u32
    );
    t.c.set_consumer(&t.depositor, &false);
    assert_eq!(
        code(t.c.try_consume(&t.depositor, &w, &1)),
        Error::NotConsumer as u32
    );
}

#[test]
fn unapproved_wallet_cannot_be_consumed() {
    let t = setup();
    let w = account(&t.e);
    assert_eq!(
        code(t.c.try_consume(&t.depositor, &w, &1)),
        Error::NotApproved as u32
    );
}

// ---------- revocation and holds ----------

#[test]
fn revoke_wallet_stops_deposits_not_payouts() {
    let t = setup();
    let w = account(&t.e);
    approve(&t, &w, 1, 1_000, 1);
    t.c.revoke(&t.revoker, &Who::Wallet(w.clone()));
    assert_eq!(t.c.status(&w), Status::Revoked);
    assert_eq!(
        code(t.c.try_consume(&t.depositor, &w, &1)),
        Error::Revoked as u32
    );
    assert!(!t.c.is_held(&w));
}

#[test]
fn revoke_holder_stops_every_wallet_and_new_records() {
    let t = setup();
    let a = account(&t.e);
    let b = account(&t.e);
    approve(&t, &a, 1, 1_000, 1);
    approve(&t, &b, 1, 1_000, 2);
    t.c.revoke(&t.revoker, &Who::Holder(b32(&t.e, 1)));
    assert_eq!(
        code(t.c.try_consume(&t.depositor, &a, &1)),
        Error::Revoked as u32
    );
    assert_eq!(
        code(t.c.try_consume(&t.depositor, &b, &1)),
        Error::Revoked as u32
    );
    let c = account(&t.e);
    let r = record(&t, &c, 1, 1_000, 3);
    let s = sign(&t, &r);
    assert_eq!(code(t.c.try_register(&r, &s)), Error::Revoked as u32);
}

#[test]
fn stranger_cannot_revoke() {
    let t = setup();
    let w = account(&t.e);
    approve(&t, &w, 1, 1_000, 1);
    let stranger = Address::generate(&t.e);
    assert_eq!(
        code(t.c.try_revoke(&stranger, &Who::Wallet(w))),
        Error::NotAllowed as u32
    );
}

#[test]
fn only_admin_undoes_a_revocation() {
    let t = setup();
    let w = account(&t.e);
    approve(&t, &w, 1, 1_000, 1);
    t.c.revoke(&t.revoker, &Who::Wallet(w.clone()));
    t.c.unrevoke(&Who::Wallet(w.clone()));
    let auths = t.e.auths();
    assert_eq!(auths[0].0, t.admin);
    assert_eq!(t.c.status(&w), Status::Approved);
}

#[test]
fn hold_by_holder_reaches_every_wallet() {
    let t = setup();
    let a = account(&t.e);
    approve(&t, &a, 1, 1_000, 1);
    t.c.hold(&Who::Holder(b32(&t.e, 1)));
    assert!(t.c.is_held(&a));
    assert_eq!(t.c.status(&a), Status::Held);
    assert_eq!(
        code(t.c.try_consume(&t.depositor, &a, &1)),
        Error::Held as u32
    );
    t.c.release(&Who::Holder(b32(&t.e, 1)));
    assert!(!t.c.is_held(&a));
}

#[test]
fn held_wallet_cannot_register() {
    let t = setup();
    let w = account(&t.e);
    t.c.hold(&Who::Wallet(w.clone()));
    let r = record(&t, &w, 1, 1_000, 1);
    let s = sign(&t, &r);
    assert_eq!(code(t.c.try_register(&r, &s)), Error::Held as u32);
}

#[test]
fn hold_needs_admin() {
    let t = setup();
    let w = account(&t.e);
    t.e.set_auths(&[]);
    assert!(t.c.try_hold(&Who::Wallet(w)).is_err());
}

// ---------- key rotation ----------

#[test]
fn rotated_key_stops_old_records() {
    let t = setup();
    let w = account(&t.e);
    let r = record(&t, &w, 1, 1_000, 1);
    let s = sign(&t, &r); // signed with the old key
    let new_key = SigningKey::from_bytes(&[8u8; 32]);
    t.c.set_checker(&BytesN::from_array(
        &t.e,
        &new_key.verifying_key().to_bytes(),
    ));
    assert!(t.c.try_register(&r, &s).is_err());
    let r2 = record(&t, &w, 1, 1_000, 2);
    t.c.register(&r2, &sign_with(&t.e, &new_key, &r2));
}

#[test]
fn bad_config_refused() {
    let t = setup();
    let bad = Config {
        max_ttl: 0,
        person_cap: 1,
        daily_new: 1,
        wallets: vec![&t.e],
    };
    assert_eq!(code(t.c.try_set_config(&bad)), Error::BadConfig as u32);
}

#[test]
fn set_admin_needs_both() {
    let t = setup();
    let new_admin = Address::generate(&t.e);
    t.c.set_admin(&new_admin);
    let auths = t.e.auths();
    assert_eq!(auths.len(), 2);
}
