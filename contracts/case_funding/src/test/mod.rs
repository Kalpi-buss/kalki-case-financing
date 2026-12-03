//! Tests for the case funding contract. `Setup` lists a case with three
//! approved backers and a 100 test USDC target; each module adds its scenarios.
extern crate std;

use crate::{tw, CaseFunding, CaseFundingClient, Terms};
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token, vec, Address, Env, String, Vec,
};

mod claims;
mod deposits;
mod escrow;
mod listing;
mod pause;
mod result;
mod solvency;

/// One test USDC at 7 decimals.
pub const U: i128 = 10_000_000;
pub const DAY: u64 = 86_400;
pub const START: u64 = 1_765_000_000;

pub struct Escrow {
    pub id: Address,
    pub props: tw::Escrow,
    pub resolver: Address,
    pub tw_fee: Address,
}

impl Escrow {
    pub fn client<'a>(&'a self, e: &'a Env) -> tw::Client<'a> {
        tw::Client::new(e, &self.id)
    }

    /// Dispute a step and resolve all of it to `to`.
    pub fn refund_step(&self, e: &Env, s: &Setup, step: u32, to: &Address) {
        let c = self.client(e);
        let m = self.props.milestones.get(step).unwrap();
        c.dispute_milestones(
            &s.team0(),
            &vec![e, step],
            &String::from_str(e, "step missed"),
        );
        c.resolve_dispute(
            &self.resolver,
            &self.tw_fee,
            &vec![e, step],
            &soroban_sdk::map![e, (to.clone(), m.amount)],
        );
    }

    /// Two approvals, then the outside signer releases the step.
    pub fn release_step(&self, e: &Env, s: &Setup, step: u32) {
        let c = self.client(e);
        c.approve_milestones(&vec![e, step], &s.team0());
        c.approve_milestones(&vec![e, step], &s.terms.team.get(1).unwrap());
        c.release_funds(&s.terms.outside, &self.tw_fee, &vec![e, step]);
    }
}

/// A funded case: target reached, escrow funded by a team signer.
pub fn funded() -> (Setup, Escrow, Address) {
    let mut s = Setup::new();
    let esc = s.with_escrow();
    let id = s.deploy().address.clone();
    let c = CaseFundingClient::new(&s.e, &id);
    s.fill(&c);
    c.fund_escrow(&s.team0(), &esc.props);
    (s, esc, id)
}

/// Team signer and outside signer approve `o`, then the 24-hour wait passes.
pub fn decide(s: &Setup, c: &CaseFundingClient, o: crate::Outcome) {
    c.approve_result(&s.team0(), &o);
    c.approve_result(&s.terms.outside, &o);
    let at = c.pending_result().unwrap().final_at;
    s.at(at);
}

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
            resolver: Address::generate(&e),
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
        mint.mint(&terms.law_firm, &(1_000 * U));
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

    /// Deploys a real Trustless Work escrow (the pinned WASM) with three steps of
    /// 30, 30 and 40 test USDC paid to the law firm, and points the terms at it.
    /// Approvers: the outside signer and both team signers, any 2. Release
    /// signers: the outside signer and the backup.
    pub fn with_escrow(&mut self) -> Escrow {
        self.with_escrow_where(|_| {})
    }

    /// As `with_escrow`, with `change` applied to the escrow before it is
    /// initialised, to build an escrow that does not match the listing.
    pub fn with_escrow_where(&mut self, change: impl Fn(&mut tw::Escrow)) -> Escrow {
        let e = &self.e;
        let admin = self.terms.admin.clone();
        let resolver = self.terms.resolver.clone();
        let tw_fee = Address::generate(e);
        let t = &self.terms;
        let step = |amount: i128| tw::Milestone {
            description: String::from_str(e, "step"),
            status: String::from_str(e, "pending"),
            evidence: String::from_str(e, ""),
            approvals: tw::MilestoneApprovals {
                target: 2,
                approval_count: 0,
                approved_by: Vec::new(e),
            },
            amount,
            dispute: tw::Dispute {
                is_disputed: false,
                reason: String::from_str(e, ""),
                resolved: false,
            },
            released: false,
            receiver: t.law_firm.clone(),
        };
        let mut props = tw::Escrow {
            engagement_id: String::from_str(e, "case-1"),
            title: String::from_str(e, "replay"),
            description: String::from_str(e, "test case"),
            platform_fee: 0,
            receiver_memo: 0,
            trustline: tw::Trustline {
                address: self.token.clone(),
            },
            roles: tw::Roles {
                approvers: vec![
                    e,
                    t.outside.clone(),
                    t.team.get(0).unwrap(),
                    t.team.get(1).unwrap(),
                ],
                service_providers: vec![e, t.law_firm.clone()],
                platform: Address::generate(e),
                release_signers: vec![e, t.outside.clone(), t.backup.clone()],
                dispute_resolvers: vec![e, resolver.clone()],
                admin: admin.clone(),
                observers: Vec::new(e),
            },
            milestones: vec![e, step(30 * U), step(30 * U), step(40 * U)],
        };
        change(&mut props);
        // The escrow's constructor admin must be the admin named in its roles.
        let hash = e.deployer().upload_contract_wasm(tw::WASM);
        let id = e.register(tw::WASM, (props.roles.admin.clone(), hash));
        let client = tw::Client::new(e, &id);
        client.initialize_escrow(&props);
        self.terms.escrow = id.clone();
        Escrow {
            id,
            props,
            resolver,
            tw_fee,
        }
    }

    /// The three backers deposit 50, 30 and 20: the target.
    pub fn fill(&self, c: &CaseFundingClient) {
        c.deposit(&self.backers[0], &(50 * U));
        c.deposit(&self.backers[1], &(30 * U));
        c.deposit(&self.backers[2], &(20 * U));
    }

    pub fn team0(&self) -> Address {
        self.terms.team.get(0).unwrap()
    }

    pub fn at(&self, t: u64) {
        self.e.ledger().set_timestamp(t);
    }
}
