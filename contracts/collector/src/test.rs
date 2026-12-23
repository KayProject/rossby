use super::*;
use soroban_sdk::{
    testutils::{Address as _, MockAuth, MockAuthInvoke},
    token::StellarAssetClient,
    vec, IntoVal,
};

struct Setup {
    env: Env,
    id: Address,
    token: Address,
    admin: Address,
    operator: Address,
    intake: Address,
    treasury: Address,
}

impl Setup {
    fn new() -> Self {
        let env = Env::default();
        env.mock_all_auths();
        let token = env.register_stellar_asset_contract_v2(Address::generate(&env)).address();
        let [admin, operator, intake, treasury] = core::array::from_fn(|_| Address::generate(&env));
        let id = env.register(
            Collector,
            (admin.clone(), operator.clone(), intake.clone(), treasury.clone(), vec![&env, token.clone()]),
        );
        Setup { env, id, token, admin, operator, intake, treasury }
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
}

fn err<T: core::fmt::Debug, E: core::fmt::Debug>(
    r: Result<Result<T, E>, Result<soroban_sdk::Error, soroban_sdk::InvokeError>>,
) -> soroban_sdk::Error {
    r.unwrap_err().unwrap()
}

#[test]
fn a_deposit_is_receipted_then_swept_to_the_treasury() {
    let s = Setup::new();
    let (c, from) = (s.client(), Address::generate(&s.env));
    s.fund(&s.id, 500);
    let r = c.receipt(&s.deposit(1), &1001, &s.token, &500, &from);
    assert_eq!((r.customer, r.amount, r.swept_at), (1001, 500, None));
    assert_eq!(c.position(&s.token), Position { balance: 500, held: 500, unmatched: 0, receipted: 500, swept: 0 });
    assert!(c.sweep(&s.deposit(1)).swept_at.is_some());
    assert_eq!(s.balance(&s.treasury), 500);
    assert_eq!(c.position(&s.token), Position { balance: 0, held: 0, unmatched: 0, receipted: 500, swept: 500 });
}

#[test]
fn collect_moves_intake_money_and_receipts_it_together() {
    let s = Setup::new();
    let c = s.client();
    s.fund(&s.intake, 70);
    c.collect(&s.deposit(1), &7, &s.token, &70, &Address::generate(&s.env));
    assert_eq!((s.balance(&s.intake), s.balance(&s.id)), (0, 70));
    assert_eq!(c.get_receipt(&s.deposit(1)).unwrap().customer, 7);
    s.fund(&s.intake, 70);
    let again = c.try_collect(&s.deposit(1), &7, &s.token, &70, &s.admin);
    assert_eq!(err(again), Error::AlreadyReceipted.into());
    assert_eq!(s.balance(&s.intake), 70);
}

#[test]
fn one_deposit_gets_one_receipt_and_one_sweep() {
    let s = Setup::new();
    let c = s.client();
    s.fund(&s.id, 1_000);
    c.receipt(&s.deposit(1), &1, &s.token, &100, &s.admin);
    assert_eq!(err(c.try_receipt(&s.deposit(1), &1, &s.token, &100, &s.admin)), Error::AlreadyReceipted.into());
    c.sweep(&s.deposit(1));
    assert_eq!(err(c.try_sweep(&s.deposit(1))), Error::AlreadySwept.into());
    assert_eq!(err(c.try_sweep(&s.deposit(9))), Error::ReceiptNotFound.into());
    assert_eq!(s.balance(&s.treasury), 100);
}

#[test]
fn receipts_never_exceed_what_the_contract_holds() {
    let s = Setup::new();
    let c = s.client();
    s.fund(&s.id, 100);
    c.receipt(&s.deposit(1), &1, &s.token, &60, &s.admin);
    assert_eq!(err(c.try_receipt(&s.deposit(2), &2, &s.token, &41, &s.admin)), Error::NotBacked.into());
    c.receipt(&s.deposit(2), &2, &s.token, &40, &s.admin);
    assert_eq!(c.position(&s.token).unmatched, 0);
}

#[test]
fn only_unmatched_money_can_be_returned() {
    let s = Setup::new();
    let (c, to) = (s.client(), Address::generate(&s.env));
    s.fund(&s.id, 100);
    c.receipt(&s.deposit(1), &1, &s.token, &60, &s.admin);
    assert_eq!(err(c.try_return_unmatched(&s.token, &to, &41)), Error::NotBacked.into());
    c.return_unmatched(&s.token, &to, &40);
    assert_eq!(s.balance(&to), 40);
    c.sweep(&s.deposit(1));
    assert_eq!(s.balance(&s.treasury), 60);
}

#[test]
fn bad_input_is_refused() {
    let s = Setup::new();
    let c = s.client();
    s.fund(&s.id, 100);
    let other = s.env.register_stellar_asset_contract_v2(s.admin.clone()).address();
    let d = s.deposit(1);
    assert_eq!(err(c.try_receipt(&d, &1, &other, &1, &s.admin)), Error::TokenNotAccepted.into());
    assert_eq!(err(c.try_receipt(&d, &1, &s.token, &0, &s.admin)), Error::InvalidAmount.into());
    assert_eq!(err(c.try_receipt(&d, &1, &s.token, &-5, &s.admin)), Error::InvalidAmount.into());
    assert_eq!(err(c.try_receipt(&d, &0, &s.token, &5, &s.admin)), Error::InvalidCustomer.into());
}

#[test]
fn pausing_stops_deposits_and_sweeps() {
    let s = Setup::new();
    let c = s.client();
    s.fund(&s.id, 100);
    c.receipt(&s.deposit(1), &1, &s.token, &50, &s.admin);
    c.set_paused(&true);
    assert_eq!(err(c.try_receipt(&s.deposit(2), &1, &s.token, &50, &s.admin)), Error::Paused.into());
    assert_eq!(err(c.try_collect(&s.deposit(2), &1, &s.token, &50, &s.admin)), Error::Paused.into());
    assert_eq!(err(c.try_sweep(&s.deposit(1))), Error::Paused.into());
    c.set_paused(&false);
    c.sweep(&s.deposit(1));
}

#[test]
fn each_role_can_only_do_its_own_job() {
    let s = Setup::new();
    let c = s.client();
    s.fund(&s.id, 100);
    s.fund(&s.intake, 100);
    let stranger = Address::generate(&s.env);
    let d = s.deposit(1);
    c.receipt(&s.deposit(5), &1, &s.token, &10, &s.admin);
    let as_user = |who: &Address, name: &'static str, args: Vec<soroban_sdk::Val>| {
        s.env.mock_auths(&[MockAuth {
            address: who,
            invoke: &MockAuthInvoke { contract: &s.id, fn_name: name, args, sub_invokes: &[] },
        }]);
    };
    let args = (d.clone(), 1u64, s.token.clone(), 10i128, stranger.clone());
    for who in [&stranger, &s.admin, &s.intake] {
        as_user(who, "receipt", args.clone().into_val(&s.env));
        assert!(c.try_receipt(&d, &1, &s.token, &10, &stranger).is_err());
        as_user(who, "sweep", (s.deposit(5),).into_val(&s.env));
        assert!(c.try_sweep(&s.deposit(5)).is_err());
    }
    for who in [&stranger, &s.operator] {
        as_user(who, "collect", args.clone().into_val(&s.env));
        assert!(c.try_collect(&d, &1, &s.token, &10, &stranger).is_err());
        as_user(who, "return_unmatched", (s.token.clone(), stranger.clone(), 1i128).into_val(&s.env));
        assert!(c.try_return_unmatched(&s.token, &stranger, &1).is_err());
        as_user(who, "set_operator", (stranger.clone(),).into_val(&s.env));
        assert!(c.try_set_operator(&stranger).is_err());
        as_user(who, "set_paused", (true,).into_val(&s.env));
        assert!(c.try_set_paused(&true).is_err());
    }
    as_user(&s.operator, "receipt", args.into_val(&s.env));
    c.receipt(&d, &1, &s.token, &10, &stranger);
}
