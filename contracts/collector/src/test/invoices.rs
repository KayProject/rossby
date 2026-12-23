use super::*;

fn invoice(s: &Setup) -> (i128, i128, bool) {
    let i = s.client().get_invoice(&INVOICE).unwrap();
    (i.paid, i.excess, i.cancelled)
}

/// Funds the contract and tries to record a payment to the invoice in the given token.
fn pay(s: &Setup, n: u8, token: &Address, amount: i128) -> Result<(), Error> {
    StellarAssetClient::new(&s.env, token).mint(&s.id, &amount);
    s.client()
        .try_receipt(
            &s.deposit(n),
            &INVOICE,
            token,
            &amount,
            &s.sender,
            &s.tx(n),
            &true,
        )
        .map(|_| ())
        .map_err(|e| Error::try_from(e.unwrap()).unwrap())
}

#[test]
fn an_exact_payment_pays_the_invoice() {
    let s = Setup::new();
    let c = s.client();
    let i = c.create_invoice(&INVOICE, &s.token, &100);
    assert_eq!(
        (i.paid, i.excess, i.cancelled, i.created_at),
        (0, 0, false, START)
    );
    assert_eq!(pay(&s, 1, &s.token, 100), Ok(()));
    assert_eq!(invoice(&s), (100, 0, false));
    assert_eq!(c.get_unclaimed(&c.excess_id(&s.deposit(1))), None);
    assert_eq!(c.sweep(&s.deposit(1)).customer, INVOICE);
    assert_eq!(s.balance(&s.treasury), 100);
    refused(c.try_cancel_invoice(&INVOICE), Error::InvoiceHasPayments);
}

#[test]
fn part_payments_add_up_and_the_last_one_is_split() {
    let s = Setup::new();
    let c = s.client();
    c.create_invoice(&INVOICE, &s.token, &100);
    assert_eq!(pay(&s, 1, &s.token, 30), Ok(()));
    assert_eq!(invoice(&s), (30, 0, false));
    refused(c.try_cancel_invoice(&INVOICE), Error::InvoiceHasPayments);
    assert_eq!(pay(&s, 2, &s.token, 95), Ok(()));
    assert_eq!(invoice(&s), (100, 25, false));
    assert_eq!(c.get_receipt(&s.deposit(2)).unwrap().amount, 70);
    let excess = c.excess_id(&s.deposit(2));
    let u = s.unclaimed(&excess);
    assert_eq!(
        (u.amount, u.reason, u.named),
        (25, Reason::Excess, Some(INVOICE))
    );
    assert_eq!(
        (u.sender, u.tx, u.needs_id),
        (s.sender.clone(), s.tx(2), true)
    );
    let p = s.books();
    assert_eq!((p.receipted, p.parked, p.unmatched), (100, 25, 0));
    c.sweep(&s.deposit(1));
    c.sweep(&s.deposit(2));
    refused(c.try_sweep(&excess), Error::ReceiptNotFound);
    assert_eq!((s.balance(&s.treasury), s.books().held), (100, 25));
}

#[test]
fn a_second_payment_is_parked_and_counted_as_excess() {
    let s = Setup::new();
    let c = s.client();
    c.create_invoice(&INVOICE, &s.token, &100);
    assert_eq!(pay(&s, 1, &s.token, 100), Ok(()));
    assert_eq!(pay(&s, 2, &s.token, 40), Err(Error::InvoiceClosed));
    let park = |n: u8, token: &Address, named: u64| {
        c.park(
            &s.deposit(n),
            token,
            &40,
            &s.sender,
            &s.tx(n),
            &Reason::InvoiceClosed,
            &Some(named),
            &false,
        )
    };
    park(2, &s.token, INVOICE);
    assert_eq!(invoice(&s), (100, 40, false));
    // Another token, or an id that is not an invoice, leaves the invoice alone.
    StellarAssetClient::new(&s.env, &s.other).mint(&s.id, &40);
    park(3, &s.other, INVOICE);
    s.fund(&s.id, 40);
    park(4, &s.token, INVOICE + 1);
    assert_eq!(invoice(&s), (100, 40, false));
    c.claim(&s.deposit(2));
    s.at(WINDOW);
    c.settle(&s.deposit(2));
    assert_eq!((s.balance(&s.sender), invoice(&s).1), (40, 40));
}

#[test]
fn parking_against_an_open_invoice_does_not_count_as_excess() {
    let s = Setup::new();
    let c = s.client();
    c.create_invoice(&INVOICE, &s.token, &100);
    let park = |n: u8| {
        s.fund(&s.id, 10);
        c.park(
            &s.deposit(n),
            &s.token,
            &10,
            &s.sender,
            &s.tx(n),
            &Reason::InvoiceClosed,
            &Some(INVOICE),
            &false,
        );
    };
    park(1);
    c.cancel_invoice(&INVOICE);
    park(2);
    assert_eq!(invoice(&s), (0, 0, true));
}

#[test]
fn a_cancelled_invoice_takes_no_money() {
    let s = Setup::new();
    let c = s.client();
    c.create_invoice(&INVOICE, &s.token, &100);
    assert!(c.cancel_invoice(&INVOICE).cancelled);
    refused(c.try_cancel_invoice(&INVOICE), Error::InvoiceClosed);
    assert_eq!(pay(&s, 1, &s.token, 100), Err(Error::InvoiceClosed));
    assert_eq!((invoice(&s), s.books().held), ((0, 0, true), 0));
}

#[test]
fn an_invoice_takes_only_its_own_token() {
    let s = Setup::new();
    s.client().create_invoice(&INVOICE, &s.token, &100);
    assert_eq!(pay(&s, 1, &s.other, 100), Err(Error::WrongToken));
    assert_eq!(invoice(&s), (0, 0, false));
}

#[test]
fn bad_invoices_are_refused() {
    let s = Setup::new();
    let c = s.client();
    let unknown = Address::generate(&s.env);
    refused(
        c.try_create_invoice(&(INVOICE - 1), &s.token, &1),
        Error::InvalidInvoice,
    );
    refused(
        c.try_create_invoice(&INVOICE, &unknown, &1),
        Error::TokenNotAccepted,
    );
    refused(
        c.try_create_invoice(&INVOICE, &s.token, &0),
        Error::InvalidAmount,
    );
    refused(c.try_cancel_invoice(&INVOICE), Error::InvoiceNotFound);
    assert_eq!(pay(&s, 1, &s.token, 5), Err(Error::InvoiceNotFound));
    c.create_invoice(&INVOICE, &s.token, &100);
    refused(
        c.try_create_invoice(&INVOICE, &s.other, &5),
        Error::InvoiceExists,
    );
    // The id just below the first invoice is an ordinary customer.
    assert_eq!(s.receipt(2, INVOICE - 1, 5).customer, INVOICE - 1);
}

#[test]
fn an_excess_id_cannot_be_used_twice() {
    let s = Setup::new();
    let c = s.client();
    c.create_invoice(&INVOICE, &s.token, &100);
    // An excess id taken first makes the whole split payment fail, leaving no trace.
    let taken = c.excess_id(&s.deposit(1));
    s.fund(&s.id, 1);
    c.park(
        &taken,
        &s.token,
        &1,
        &s.sender,
        &s.tx(1),
        &Reason::NoId,
        &None,
        &false,
    );
    assert_eq!(pay(&s, 1, &s.token, 150), Err(Error::AlreadyParked));
    assert_eq!((invoice(&s), s.books().held), ((0, 0, false), 1));
    assert_eq!(c.get_receipt(&s.deposit(1)), None);
    s.fund(&s.id, 1);
    c.receipt(
        &c.excess_id(&s.deposit(2)),
        &1,
        &s.token,
        &1,
        &s.sender,
        &s.tx(2),
        &false,
    );
    assert_eq!(pay(&s, 2, &s.token, 150), Err(Error::AlreadyReceipted));
    // An excess id created by a split is taken for every later caller.
    assert_eq!(pay(&s, 3, &s.token, 150), Ok(()));
    let excess = c.excess_id(&s.deposit(3));
    refused(
        c.try_receipt(&excess, &1, &s.token, &50, &s.sender, &s.tx(3), &false),
        Error::AlreadyParked,
    );
    refused(
        c.try_park(
            &excess,
            &s.token,
            &50,
            &s.sender,
            &s.tx(3),
            &Reason::NoId,
            &None,
            &false,
        ),
        Error::AlreadyParked,
    );
    s.books();
}

#[test]
fn the_excess_id_is_a_hash_of_the_deposit_and_a_label() {
    let s = Setup::new();
    let mut bytes = std::vec![1u8; 32];
    bytes.extend_from_slice(b"excess");
    let expected = s
        .env
        .crypto()
        .sha256(&soroban_sdk::Bytes::from_slice(&s.env, &bytes))
        .to_bytes();
    assert_eq!(s.client().excess_id(&s.deposit(1)), expected);
}

#[test]
fn collect_splits_an_overpayment_too() {
    let s = Setup::new();
    let c = s.client();
    c.create_invoice(&INVOICE, &s.token, &100);
    s.fund(&s.intake, 130);
    c.collect(
        &s.deposit(1),
        &INVOICE,
        &s.token,
        &130,
        &s.sender,
        &s.tx(1),
        &false,
    );
    let p = s.books();
    assert_eq!((p.receipted, p.parked, p.unmatched), (100, 30, 0));
}
