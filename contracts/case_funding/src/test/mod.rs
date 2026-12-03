//! Tests for the case funding contract. `Setup` lists a case with three
//! approved backers and a 100 test USDC target; each module adds its scenarios.
extern crate std;

use crate::{CaseFunding, CaseFundingClient, Terms};
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token, vec, Address, Env,
};

mod deposits;
mod listing;

/// One test USDC at 7 decimals.
pub const U: i128 = 10_000_000;
pub const DAY: u64 = 86_400;
pub const START: u64 = 1_765_000_000;

/// The contract error a `try_` call returned.
pub fn err<T: core::fmt::Debug, E: core::fmt::Debug>(
    r: Result<T, Result<soroban_sdk::Error, E>>,
) -> crate::Error {
    match r {
        Err(Ok(e)) => crate::Error::try_from(e).expect("not a contract error"),
        other => panic!("expected a contract error, got {other:?}"),
    }
}

pub struct Setup {
    pub e: Env,
    pub token: Address,
    pub terms: Terms,
    pub backers: [Address; 3],
    pub outsider: Address,
}

impl Setup {
    /// Terms for a 100 test USDC case: deadline in 10 days, end in 60.
    pub fn new() -> Self {
        let e = Env::default();
        e.mock_all_auths();
        e.ledger().set_timestamp(START);
        let issuer = Address::generate(&e);
        let token = e.register_stellar_asset_contract_v2(issuer).address();
        let backers = [
            Address::generate(&e),
            Address::generate(&e),
            Address::generate(&e),
        ];
        let mint = token::StellarAssetClient::new(&e, &token);
        for b in backers.iter() {
            mint.mint(b, &(1_000 * U));
        }
        let outsider = Address::generate(&e);
        mint.mint(&outsider, &(1_000 * U));
        let terms = Terms {
            token: token.clone(),
            escrow: Address::generate(&e),
            law_firm: Address::generate(&e),
            admin: Address::generate(&e),
            pauser: Address::generate(&e),
            team: vec![&e, Address::generate(&e), Address::generate(&e)],
            outside: Address::generate(&e),
            backup: Address::generate(&e),
            backers: vec![
                &e,
                backers[0].clone(),
                backers[1].clone(),
                backers[2].clone(),
            ],
            target: 100 * U,
            cap: crate::MAX_CAP,
            backers_part: 100 * U,
            fee_bps: 0,
            fund_deadline: START + 10 * DAY,
            end_date: START + 60 * DAY,
        };
        Setup {
            e,
            token,
            terms,
            backers,
            outsider,
        }
    }

    pub fn deploy(&self) -> CaseFundingClient<'_> {
        let id = self.e.register(CaseFunding, (self.terms.clone(),));
        CaseFundingClient::new(&self.e, &id)
    }

    pub fn tok(&self) -> token::Client<'_> {
        token::Client::new(&self.e, &self.token)
    }

    pub fn at(&self, t: u64) {
        self.e.ledger().set_timestamp(t);
    }
}
