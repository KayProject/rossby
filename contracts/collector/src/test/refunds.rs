use super::*;
use soroban_sdk::{
    testutils::{Events as _, MuxedAddress as _},
    Event as _,
};

fn custodial(s: &Setup) -> (BytesN<32>, MuxedAddress) {
    s.client()
        .register_custodian(&s.sender, &Address::generate(&s.env));
    let d = s.park_from(1, 100, &s.sender, true);
    (d, MuxedAddress::new(s.sender.clone(), 77))
}

#[test]
fn a_claim_pays_the_sender_once_after_the_window() {
    let s = Setup::new();
    let c = s.client();
    let d = s.park(1, 100);
    let u = s.unclaimed(&d);
    assert_eq!(
        (u.state, u.parked_at, u.expires_at),
        (State::Parked, START, START + EXPIRY)
    );
    refused(c.try_settle(&d), Error::NotClaimed);
    assert_eq!(c.claim(&d).ready_at, Some(START + WINDOW));
    refused(c.try_claim(&d), Error::NotParked);
    s.at(WINDOW - 1);
    refused(c.try_settle(&d), Error::TooEarly);
    s.at(WINDOW);
    let u = c.settle(&d);
    assert_eq!(
        (u.state, u.refunded_at),
        (State::Refunded, Some(START + WINDOW))
    );
    assert_eq!((s.balance(&s.sender), s.books().refunded), (100, 100));
}

#[test]
fn a_refunded_deposit_is_finished() {
    let s = Setup::new();
    let c = s.client();
    let d = s.park(1, 100);
    s.fund(&s.id, 500);
    c.claim(&d);
    s.at(EXPIRY);
    c.settle(&d);
    refused(c.try_settle(&d), Error::AlreadyRefunded);
    refused(c.try_expire(&d), Error::AlreadyRefunded);
    refused(c.try_claim(&d), Error::AlreadyRefunded);
    refused(c.try_challenge(&d), Error::AlreadyRefunded);
    refused(c.try_approve(&d), Error::AlreadyRefunded);
    refused(c.try_request_credit(&d, &1), Error::AlreadyRefunded);
    refused(c.try_accept_credit(&d, &1), Error::AlreadyRefunded);
    refused(
        c.try_vouch(&d, MuxedAddress::new(s.sender.clone(), 1)),
        Error::AlreadyRefunded,
    );
    refused(c.try_sweep(&d), Error::ReceiptNotFound);
    assert_eq!((s.balance(&s.sender), s.balance(&s.id)), (100, 500));
}

#[test]
fn unknown_deposits_are_refused() {
    let s = Setup::new();
    let c = s.client();
    let d = s.deposit(9);
    s.receipt(1, 1, 50);
    for d in [&d, &s.deposit(1)] {
        refused(c.try_claim(d), Error::UnclaimedNotFound);
        refused(c.try_settle(d), Error::UnclaimedNotFound);
        refused(c.try_expire(d), Error::UnclaimedNotFound);
        refused(c.try_challenge(d), Error::UnclaimedNotFound);
        refused(c.try_approve(d), Error::UnclaimedNotFound);
        refused(c.try_request_credit(d, &1), Error::UnclaimedNotFound);
        refused(c.try_accept_credit(d, &1), Error::UnclaimedNotFound);
    }
}

#[test]
fn unclaimed_money_goes_back_at_expiry_and_not_before() {
    let s = Setup::new();
    let c = s.client();
    let d = s.park(1, 100);
    s.at(EXPIRY - 1);
    refused(c.try_expire(&d), Error::TooEarly);
    s.at(EXPIRY);
    c.expire(&d);
    refused(c.try_claim(&d), Error::AlreadyRefunded);
    assert_eq!(s.balance(&s.sender), 100);
    s.books();
}

#[test]
fn expiry_waits_for_an_open_claim_window() {
    let s = Setup::new();
    let c = s.client();
    let (first, late) = (s.park(1, 100), s.park(2, 40));
    s.at(EXPIRY - 1);
    c.claim(&first);
    s.at(EXPIRY);
    refused(c.try_expire(&first), Error::TooEarly);
    c.claim(&late);
    refused(c.try_expire(&late), Error::TooEarly);
    c.challenge(&first);
    s.at(EXPIRY + WINDOW - 2);
    refused(c.try_expire(&first), Error::TooEarly);
    s.at(EXPIRY + WINDOW - 1);
    c.expire(&first);
    refused(c.try_expire(&late), Error::TooEarly);
    s.at(EXPIRY + WINDOW);
    c.expire(&late);
    assert_eq!(s.balance(&s.sender), 140);
}

#[test]
fn a_challenge_only_works_inside_the_window() {
    let s = Setup::new();
    let c = s.client();
    let d = s.park(1, 100);
    refused(c.try_challenge(&d), Error::NotClaimed);
    c.claim(&d);
    s.at(WINDOW);
    refused(c.try_challenge(&d), Error::WindowClosed);
    c.settle(&d);
    assert_eq!(s.balance(&s.sender), 100);
}

#[test]
fn a_challenge_delays_but_never_seizes() {
    let s = Setup::new();
    let c = s.client();
    let d = s.park(1, 100);
    c.claim(&d);
    s.at(WINDOW - 1);
    c.challenge(&d);
    refused(c.try_challenge(&d), Error::NotClaimed);
    refused(c.try_claim(&d), Error::NotParked);
    s.at(EXPIRY - 1);
    refused(c.try_settle(&d), Error::NeedsApproval);
    s.at(EXPIRY);
    c.expire(&d);
    assert_eq!(s.balance(&s.sender), 100);
}

#[test]
fn approval_settles_at_once_and_a_challenge_clears_it() {
    let s = Setup::new();
    let c = s.client();
    let d = s.park(1, 100);
    c.approve(&d);
    refused(c.try_settle(&d), Error::NotClaimed);
    c.claim(&d);
    assert!(!c.challenge(&d).approved);
    refused(c.try_settle(&d), Error::NeedsApproval);
    c.approve(&d);
    c.settle(&d);
    assert_eq!(s.balance(&s.sender), 100);
}

#[test]
fn large_refunds_need_approval_until_expiry() {
    let s = Setup::new();
    let c = s.client();
    let (at, below, unapproved) = (s.park(1, LIMIT), s.park(2, LIMIT - 1), s.park(3, LIMIT));
    assert!(s.unclaimed(&at).needs_approval);
    assert!(!s.unclaimed(&below).needs_approval);
    for d in [&at, &below, &unapproved] {
        c.claim(d);
    }
    s.at(WINDOW);
    refused(c.try_settle(&at), Error::NeedsApproval);
    c.settle(&below);
    c.approve(&at);
    c.settle(&at);
    s.at(EXPIRY);
    refused(c.try_settle(&unapproved), Error::NeedsApproval);
    c.expire(&unapproved);
    assert_eq!(s.balance(&s.sender), 3 * LIMIT - 1);
}

#[test]
fn a_custodial_deposit_never_refunds_without_an_id_unless_approved() {
    let s = Setup::new();
    let c = s.client();
    let (d, _) = custodial(&s);
    refused(c.try_claim(&d), Error::NeedsCustomerId);
    refused(c.try_settle(&d), Error::NotClaimed);
    s.at(EXPIRY * 100);
    refused(c.try_expire(&d), Error::NeedsApproval);
    refused(c.try_claim(&d), Error::NeedsCustomerId);
    c.approve(&d);
    refused(c.try_claim(&d), Error::NeedsCustomerId);
    refused(c.try_settle(&d), Error::NotClaimed);
    c.expire(&d);
    assert_eq!(s.balance(&s.sender), 100);
}

#[test]
fn a_voucher_can_only_add_an_id_to_the_recorded_sender() {
    let s = Setup::new();
    let c = s.client();
    let (d, to) = custodial(&s);
    let elsewhere = MuxedAddress::new(Address::generate(&s.env), 77);
    refused(c.try_vouch(&d, &elsewhere), Error::WrongAccount);
    refused(
        c.try_vouch(&d, MuxedAddress::from(s.sender.clone())),
        Error::MissingId,
    );
    assert_eq!(s.unclaimed(&d).state, State::Parked);
    let u = c.vouch(&d, &to);
    assert_eq!(
        (u.state, u.ready_at),
        (State::Claimed, Some(START + WINDOW))
    );
    assert_eq!(u.refund_to, Some(to.to_strkey()));
    refused(
        c.try_vouch(&d, MuxedAddress::new(s.sender.clone(), 78)),
        Error::NotParked,
    );
    refused(c.try_settle(&d), Error::TooEarly);
}

#[test]
fn an_unregistered_sender_has_no_voucher() {
    let s = Setup::new();
    let d = s.park_from(1, 100, &s.sender, true);
    refused(
        s.client()
            .try_vouch(&d, MuxedAddress::new(s.sender.clone(), 1)),
        Error::CustodianNotFound,
    );
}

#[test]
fn a_challenged_vouch_still_expires_to_the_named_customer() {
    let s = Setup::new();
    let c = s.client();
    let (d, to) = custodial(&s);
    c.vouch(&d, &to);
    c.challenge(&d);
    s.at(EXPIRY);
    assert_eq!(c.expire(&d).refund_to, Some(to.to_strkey()));
    assert_eq!(s.balance(&s.sender), 100);
}

#[test]
fn parked_money_cannot_be_swept() {
    let s = Setup::new();
    let c = s.client();
    let d = s.park(1, 100);
    s.receipt(2, 1, 50);
    refused(c.try_sweep(&d), Error::ReceiptNotFound);
    c.claim(&d);
    refused(c.try_sweep(&d), Error::ReceiptNotFound);
    c.sweep(&s.deposit(2));
    assert_eq!((s.balance(&s.treasury), s.books().held), (50, 100));
}

#[test]
fn events_carry_the_record() {
    let s = Setup::new();
    let c = s.client();
    let d = s.park(1, 100);
    let ours = |s: &Setup| s.env.events().all().filter_by_contract(&s.id);
    assert_eq!(
        ours(&s),
        std::vec![Parked {
            deposit: d.clone(),
            token: s.token.clone(),
            amount: 100,
            sender: s.sender.clone(),
            tx: s.tx(1),
            reason: Reason::NoId,
            named: None,
            needs_id: false,
            expires_at: START + EXPIRY,
        }
        .to_xdr(&s.env, &s.id)]
    );
    c.claim(&d);
    assert_eq!(
        ours(&s),
        std::vec![Claimed {
            deposit: d.clone(),
            refund_to: None,
            ready_at: START + WINDOW,
        }
        .to_xdr(&s.env, &s.id)]
    );
    s.at(WINDOW);
    c.settle(&d);
    assert_eq!(
        ours(&s),
        std::vec![Refunded {
            deposit: d,
            to: s.sender.clone(),
            refund_to: None,
            token: s.token.clone(),
            amount: 100,
            tx: s.tx(1),
        }
        .to_xdr(&s.env, &s.id)]
    );
}
