extern crate std;

mod access;
mod credits;
mod fuzz;
mod invoices;
mod muxed;
mod receipts;
mod refunds;

use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger, StellarAssetContract},
    token::StellarAssetClient,
    vec, InvokeError, TryFromVal,
};

const START: u64 = 1_000_000;
const WINDOW: u64 = 120;
const EXPIRY: u64 = 600;
const LIMIT: i128 = 1_000;
const INVOICE: u64 = FIRST_INVOICE;

struct Setup {
    env: Env,
    id: Address,
    asset: StellarAssetContract,
    token: Address,
    /// A second accepted token.
    other: Address,
    admin: Address,
    operator: Address,
    intake: Address,
    treasury: Address,
    sender: Address,
}

impl Setup {
    fn new() -> Self {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().set_timestamp(START);
        let asset = env.register_stellar_asset_contract_v2(Address::generate(&env));
        let token = asset.address();
        let other = env
            .register_stellar_asset_contract_v2(Address::generate(&env))
            .address();
        let [admin, operator, intake, treasury, sender] =
            core::array::from_fn(|_| Address::generate(&env));
        let id = env.register(
            Collector,
            (
                admin.clone(),
                operator.clone(),
                intake.clone(),
                treasury.clone(),
                vec![&env, token.clone(), other.clone()],
                vec![&env, LIMIT, LIMIT],
                WINDOW,
                EXPIRY,
            ),
        );
        Setup {
            env,
            id,
            asset,
            token,
            other,
            admin,
            operator,
            intake,
            treasury,
            sender,
        }
    }

    fn client(&self) -> CollectorClient<'_> {
        CollectorClient::new(&self.env, &self.id)
    }

    fn fund(&self, to: &Address, amount: i128) {
        StellarAssetClient::new(&self.env, &self.token).mint(to, &amount);
    }

    fn balance(&self, of: &Address) -> i128 {
        TokenClient::new(&self.env, &self.token).balance(of)
    }

    fn deposit(&self, n: u8) -> BytesN<32> {
        BytesN::from_array(&self.env, &[n; 32])
    }

    /// The hash of the payment behind `deposit(n)`.
    fn tx(&self, n: u8) -> BytesN<32> {
        BytesN::from_array(&self.env, &[n ^ 0xff; 32])
    }

    fn at(&self, seconds: u64) {
        self.env.ledger().set_timestamp(START + seconds);
    }

    /// Funds the contract and records a receipt for the same amount.
    fn receipt(&self, n: u8, customer: u64, amount: i128) -> Receipt {
        self.fund(&self.id, amount);
        self.client().receipt(
            &self.deposit(n),
            &customer,
            &self.token,
            &amount,
            &self.sender,
            &self.tx(n),
            &false,
        )
    }

    /// Funds the contract and parks the same amount with no id.
    fn park_from(&self, n: u8, amount: i128, sender: &Address, needs_id: bool) -> BytesN<32> {
        self.fund(&self.id, amount);
        self.client().park(
            &self.deposit(n),
            &self.token,
            &amount,
            sender,
            &self.tx(n),
            &Reason::NoId,
            &None,
            &needs_id,
        );
        self.deposit(n)
    }

    fn park(&self, n: u8, amount: i128) -> BytesN<32> {
        self.park_from(n, amount, &self.sender, false)
    }

    fn unclaimed(&self, deposit: &BytesN<32>) -> Unclaimed {
        self.client().get_unclaimed(deposit).unwrap()
    }

    /// The books, after checking that they add up and are covered by the balance.
    fn books(&self) -> Position {
        let p = self.client().position(&self.token);
        assert_eq!(p.balance, self.balance(&self.id));
        assert_eq!(
            p.held,
            p.receipted - p.swept + p.parked - p.refunded - p.credited
        );
        assert_eq!(p.unmatched, p.balance - p.held);
        assert!(p.held >= 0 && p.unmatched >= 0);
        p
    }
}

/// Asserts that a call failed with one of the contract's own errors.
#[track_caller]
fn refused<T: core::fmt::Debug, E: core::fmt::Debug>(
    result: Result<Result<T, E>, Result<soroban_sdk::Error, InvokeError>>,
    error: Error,
) {
    assert_eq!(result.unwrap_err().unwrap(), error.into());
}
