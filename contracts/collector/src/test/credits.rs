use super::*;
use soroban_sdk::{
    testutils::{Events as _, MuxedAddress as _},
    Event as _,
};

fn invoice(s: &Setup) -> (i128, i128) {
    let i = s.client().get_invoice(&INVOICE).unwrap();
    (i.paid, i.excess)
}

#[test]
fn a_credit_turns_parked_money_into_a_receipt() {
    let s = Setup::new();
    let c = s.client();
    let d = s.park(1, 100);
    let u = c.request_credit(&d, &1001);
    assert_eq!((u.state, u.credit_to), (State::Parked, Some(1001)));
    let r = c.accept_credit(&d, &1001);
    assert_eq!(
        (r.customer, r.amount, r.tx, r.sender),
        (1001, 100, s.tx(1), s.sender.clone())
    );
    assert_eq!(s.unclaimed(&d).state, State::Credited);
    let p = s.books();
    assert_eq!(
        (p.parked, p.credited, p.receipted, p.held),
        (100, 100, 100, 100)
    );
    c.sweep(&d);
    refused(c.try_sweep(&d), Error::AlreadySwept);
    assert_eq!((s.balance(&s.treasury), s.books().held), (100, 0));
}

#[test]
fn credited_money_cannot_be_refunded_or_credited_again() {
    let s = Setup::new();
    let c = s.client();
    let d = s.park(1, 100);
    s.fund(&s.id, 500);
    c.approve(&d);
    c.request_credit(&d, &7);
    c.accept_credit(&d, &7);
    s.at(EXPIRY);
    refused(c.try_claim(&d), Error::AlreadyCredited);
    refused(c.try_settle(&d), Error::AlreadyCredited);
    refused(c.try_expire(&d), Error::AlreadyCredited);
    refused(c.try_approve(&d), Error::AlreadyCredited);
    refused(c.try_challenge(&d), Error::AlreadyCredited);
    refused(c.try_request_credit(&d, &7), Error::AlreadyCredited);
    refused(c.try_accept_credit(&d, &7), Error::AlreadyCredited);
    refused(
        c.try_receipt(&d, &7, &s.token, &100, &s.sender, &s.tx(1), &false),
        Error::AlreadyReceipted,
    );
    assert_eq!((s.balance(&s.sender), s.books().unmatched), (0, 500));
}

#[test]
fn only_the_number_last_asked_for_is_accepted() {
    let s = Setup::new();
    let c = s.client();
    let d = s.park(1, 100);
    refused(c.try_accept_credit(&d, &7), Error::NoCreditRequest);
    refused(c.try_request_credit(&d, &0), Error::InvalidCustomer);
    c.request_credit(&d, &7);
    c.request_credit(&d, &8);
    refused(c.try_accept_credit(&d, &7), Error::CreditMismatch);
    assert_eq!(c.accept_credit(&d, &8).customer, 8);
}

#[test]
fn a_credit_must_come_before_expiry() {
    let s = Setup::new();
    let c = s.client();
    let (asked, silent) = (s.park(1, 100), s.park(2, 50));
    s.at(EXPIRY - 1);
    c.request_credit(&asked, &7);
    s.at(EXPIRY);
    refused(c.try_accept_credit(&asked, &7), Error::Expired);
    refused(c.try_request_credit(&silent, &7), Error::Expired);
    c.expire(&asked);
    c.expire(&silent);
    assert_eq!((s.balance(&s.sender), s.books().credited), (150, 0));
}

#[test]
fn a_claim_or_vouch_withdraws_the_request() {
    let s = Setup::new();
    let c = s.client();
    c.register_custodian(&s.sender, &Address::generate(&s.env));
    let (claimed, vouched) = (s.park(1, 100), s.park_from(2, 50, &s.sender, true));
    c.request_credit(&claimed, &7);
    c.request_credit(&vouched, &7);
    assert_eq!(c.claim(&claimed).credit_to, None);
    let to = MuxedAddress::new(s.sender.clone(), 5);
    assert_eq!(c.vouch(&vouched, &to).credit_to, None);
    for d in [&claimed, &vouched] {
        refused(c.try_request_credit(d, &7), Error::NotParked);
        refused(c.try_accept_credit(d, &7), Error::NotParked);
        c.challenge(d);
        refused(c.try_request_credit(d, &7), Error::NotParked);
        refused(c.try_accept_credit(d, &7), Error::NotParked);
    }
}

#[test]
fn a_custodial_sender_can_ask_for_credit_itself() {
    let s = Setup::new();
    let c = s.client();
    let d = s.park_from(1, 100, &s.sender, true);
    c.request_credit(&d, &7);
    assert_eq!(c.accept_credit(&d, &7).amount, 100);
}

#[test]
fn an_invoice_can_be_credited_in_part_then_exactly() {
    let s = Setup::new();
    let c = s.client();
    c.create_invoice(&INVOICE, &s.token, &100);
    for (n, amount, paid) in [(1, 30, 30), (2, 70, 100)] {
        let d = s.park(n, amount);
        c.request_credit(&d, &INVOICE);
        assert_eq!(c.accept_credit(&d, &INVOICE).amount, amount);
        assert_eq!(invoice(&s), (paid, 0));
        assert_eq!(c.get_unclaimed(&c.excess_id(&d)), None);
    }
    let p = s.books();
    assert_eq!(
        (p.receipted, p.credited, p.held, p.unmatched),
        (100, 100, 100, 0)
    );
}

#[test]
fn crediting_more_than_an_invoice_parks_the_rest() {
    let s = Setup::new();
    let c = s.client();
    c.create_invoice(&INVOICE, &s.token, &100);
    let d = s.park_from(1, 160, &s.sender, true);
    c.request_credit(&d, &INVOICE);
    s.at(10);
    c.accept_credit(&d, &INVOICE);
    let ours = s.env.events().all().filter_by_contract(&s.id);
    let credited = Credited {
        deposit: d.clone(),
        customer: INVOICE,
        amount: 160,
    };
    assert_eq!(ours.events().len(), 4);
    assert_eq!(ours.events()[0], credited.to_xdr(&s.env, &s.id));
    assert_eq!(invoice(&s), (100, 60));
    assert_eq!(c.get_receipt(&d).unwrap().amount, 100);
    let excess = c.excess_id(&d);
    let u = s.unclaimed(&excess);
    assert_eq!(
        (u.amount, u.reason, u.state),
        (60, Reason::Excess, State::Parked)
    );
    assert_eq!((u.needs_id, u.credit_to), (true, None));
    assert_eq!(u.expires_at, START + 10 + EXPIRY);
    let p = s.books();
    assert_eq!((p.parked, p.credited, p.receipted), (220, 160, 100));
    assert_eq!((p.held, p.unmatched), (160, 0));
    // The rest can be credited again, to a customer this time.
    c.request_credit(&excess, &7);
    c.accept_credit(&excess, &7);
    c.sweep(&d);
    c.sweep(&excess);
    assert_eq!((s.balance(&s.treasury), s.books().held), (160, 0));
}

#[test]
fn a_credit_to_an_unusable_invoice_changes_nothing() {
    let s = Setup::new();
    let c = s.client();
    let d = s.park(1, 100);
    let attempt = |invoice: u64, error| {
        c.request_credit(&d, &invoice);
        let before = (s.unclaimed(&d), s.books());
        refused(c.try_accept_credit(&d, &invoice), error);
        assert_eq!((s.unclaimed(&d), s.books()), before);
        assert_eq!(c.get_receipt(&d), None);
    };
    attempt(INVOICE, Error::InvoiceNotFound);
    c.create_invoice(&INVOICE, &s.other, &100);
    attempt(INVOICE, Error::WrongToken);
    c.cancel_invoice(&INVOICE);
    attempt(INVOICE, Error::InvoiceClosed);
    c.claim(&d);
    s.at(WINDOW);
    c.settle(&d);
    assert_eq!(s.balance(&s.sender), 100);
}
