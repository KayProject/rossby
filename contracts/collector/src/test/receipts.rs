use super::*;
use soroban_sdk::testutils::IssuerFlags;

#[test]
fn a_deposit_is_receipted_then_swept_to_the_treasury() {
    let s = Setup::new();
    let c = s.client();
    let r = s.receipt(1, 1001, 500);
    assert_eq!((r.customer, r.amount, r.swept_at), (1001, 500, None));
    assert_eq!((r.tx, r.received_at), (s.tx(1), START));
    let p = s.books();
    assert_eq!((p.held, p.unmatched, p.receipted), (500, 0, 500));
    assert!(c.sweep(&s.deposit(1)).swept_at.is_some());
    assert_eq!(s.balance(&s.treasury), 500);
    assert_eq!((s.books().held, s.books().swept), (0, 500));
}

#[test]
fn collect_moves_intake_money_and_receipts_it_together() {
    let s = Setup::new();
    let c = s.client();
    s.fund(&s.intake, 140);
    let collect = |n| {
        c.try_collect(
            &s.deposit(n),
            &7,
            &s.token,
            &70,
            &s.sender,
            &s.tx(n),
            &false,
        )
    };
    assert!(collect(1).is_ok());
    assert_eq!((s.balance(&s.intake), s.balance(&s.id)), (70, 70));
    refused(collect(1), Error::AlreadyReceipted);
    assert_eq!((s.balance(&s.intake), s.books().held), (70, 70));
}

#[test]
fn collect_unclaimed_moves_intake_money_and_parks_it_together() {
    let s = Setup::new();
    let c = s.client();
    s.fund(&s.intake, 100);
    let collect = |n, amount| {
        c.try_collect_unclaimed(
            &s.deposit(n),
            &s.token,
            &amount,
            &s.sender,
            &s.tx(n),
            &Reason::UnknownId,
            &Some(42),
            &false,
        )
    };
    assert!(collect(1, 60).is_ok());
    let u = s.unclaimed(&s.deposit(1));
    assert_eq!(
        (u.amount, u.named, u.reason),
        (60, Some(42), Reason::UnknownId)
    );
    refused(collect(1, 40), Error::AlreadyParked);
    // The intake account holds less than this, so the token refuses and nothing is recorded.
    assert!(collect(2, 41).is_err());
    assert_eq!(c.get_unclaimed(&s.deposit(2)), None);
    assert_eq!((s.balance(&s.intake), s.books().parked), (40, 60));
}

#[test]
fn one_deposit_gets_one_receipt_and_one_sweep() {
    let s = Setup::new();
    let c = s.client();
    s.receipt(1, 1, 100);
    s.fund(&s.id, 900);
    let d = s.deposit(1);
    refused(
        c.try_receipt(&d, &1, &s.token, &100, &s.sender, &s.tx(1), &false),
        Error::AlreadyReceipted,
    );
    c.sweep(&d);
    refused(c.try_sweep(&d), Error::AlreadySwept);
    refused(c.try_sweep(&s.deposit(9)), Error::ReceiptNotFound);
    // Sweeping does not free the id.
    refused(
        c.try_receipt(&d, &1, &s.token, &100, &s.sender, &s.tx(1), &false),
        Error::AlreadyReceipted,
    );
    assert_eq!(s.balance(&s.treasury), 100);
}

#[test]
fn a_deposit_id_is_used_once_across_receipts_and_parked_money() {
    let s = Setup::new();
    let c = s.client();
    s.receipt(1, 1, 10);
    let parked = s.park(2, 10);
    s.fund(&s.id, 100);
    let receipt = |d: &BytesN<32>| c.try_receipt(d, &1, &s.token, &10, &s.sender, &s.tx(1), &false);
    let park = |d: &BytesN<32>| {
        c.try_park(
            d,
            &s.token,
            &10,
            &s.sender,
            &s.tx(1),
            &Reason::NoId,
            &None,
            &false,
        )
    };
    refused(park(&s.deposit(1)), Error::AlreadyReceipted);
    refused(park(&parked), Error::AlreadyParked);
    refused(receipt(&parked), Error::AlreadyParked);
    s.at(EXPIRY);
    c.expire(&parked);
    refused(receipt(&parked), Error::AlreadyParked);
    refused(park(&parked), Error::AlreadyParked);
    assert_eq!(s.books().unmatched, 100);
}

#[test]
fn records_never_exceed_what_the_contract_holds() {
    let s = Setup::new();
    let c = s.client();
    s.receipt(1, 1, 60);
    s.park(2, 50);
    s.fund(&s.id, 40);
    refused(
        c.try_receipt(
            &s.deposit(3),
            &2,
            &s.token,
            &41,
            &s.sender,
            &s.tx(3),
            &false,
        ),
        Error::NotBacked,
    );
    refused(
        c.try_park(
            &s.deposit(3),
            &s.token,
            &41,
            &s.sender,
            &s.tx(3),
            &Reason::NoId,
            &None,
            &false,
        ),
        Error::NotBacked,
    );
    c.receipt(
        &s.deposit(3),
        &2,
        &s.token,
        &40,
        &s.sender,
        &s.tx(3),
        &false,
    );
    assert_eq!(s.books().unmatched, 0);
}

#[test]
fn bad_input_is_refused() {
    let s = Setup::new();
    let c = s.client();
    s.fund(&s.id, 100);
    let unknown = s
        .env
        .register_stellar_asset_contract_v2(s.admin.clone())
        .address();
    let d = s.deposit(1);
    let receipt = |customer, token: &Address, amount| {
        c.try_receipt(&d, &customer, token, &amount, &s.sender, &s.tx(1), &false)
    };
    refused(receipt(1, &unknown, 1), Error::TokenNotAccepted);
    refused(receipt(1, &s.token, 0), Error::InvalidAmount);
    refused(receipt(1, &s.token, -5), Error::InvalidAmount);
    refused(receipt(0, &s.token, 5), Error::InvalidCustomer);
    let park = |token: &Address, amount| {
        c.try_park(
            &d,
            token,
            &amount,
            &s.sender,
            &s.tx(1),
            &Reason::NoId,
            &None,
            &false,
        )
    };
    refused(park(&unknown, 1), Error::TokenNotAccepted);
    refused(park(&s.token, 0), Error::InvalidAmount);
    refused(park(&s.token, -5), Error::InvalidAmount);
    refused(
        c.try_collect(&d, &1, &unknown, &1, &s.sender, &s.tx(1), &false),
        Error::TokenNotAccepted,
    );
    assert_eq!(s.books().unmatched, 100);
}

#[test]
fn a_failed_sweep_changes_nothing() {
    let s = Setup::new();
    let c = s.client();
    s.receipt(1, 1, 100);
    let before = s.books();
    s.asset.issuer().set_flag(IssuerFlags::RevocableFlag);
    let sac = StellarAssetClient::new(&s.env, &s.token);
    s.fund(&s.treasury, 1);
    sac.set_authorized(&s.treasury, &false);
    assert!(c.try_sweep(&s.deposit(1)).is_err());
    assert_eq!(c.get_receipt(&s.deposit(1)).unwrap().swept_at, None);
    assert_eq!(s.books(), before);
    sac.set_authorized(&s.treasury, &true);
    c.sweep(&s.deposit(1));
    assert_eq!(s.balance(&s.treasury), 101);
}

#[test]
fn the_constructor_refuses_unsafe_settings() {
    let s = Setup::new();
    let deploy = |limits: Vec<i128>, window: u64, expiry: u64| {
        let args = (
            s.admin.clone(),
            s.operator.clone(),
            s.intake.clone(),
            s.treasury.clone(),
            vec![&s.env, s.token.clone()],
            limits,
            window,
            expiry,
        );
        std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            s.env.register(Collector, args)
        }))
        .is_ok()
    };
    assert!(deploy(vec![&s.env, 1], 60, 120));
    assert!(!deploy(vec![&s.env], 60, 120));
    assert!(!deploy(vec![&s.env, 1, 1], 60, 120));
    assert!(!deploy(vec![&s.env, 0], 60, 120));
    assert!(!deploy(vec![&s.env, -1], 60, 120));
    assert!(!deploy(vec![&s.env, 1], 59, 120));
    assert!(!deploy(vec![&s.env, 1], 60, 119));
    assert!(!deploy(vec![&s.env, 1], 61, 121));
    assert!(!deploy(vec![&s.env, 1], u64::MAX, u64::MAX));
}
