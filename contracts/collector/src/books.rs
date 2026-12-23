//! Rules for recording money that has arrived and for paying it back.

use crate::{
    events::{Claimed, Credited, InvoiceChanged, Parked, Receipted, Refunded},
    store,
    types::{Config, Error, Invoice, Reason, Receipt, State, Unclaimed, FIRST_INVOICE},
};
use soroban_sdk::{
    panic_with_error, token::TokenClient, Address, Bytes, BytesN, Env, MuxedAddress, String,
};

/// One payment as the operator or the intake account reports it.
pub struct Deposit {
    pub id: BytesN<32>,
    pub token: Address,
    pub amount: i128,
    pub sender: Address,
    pub tx: BytesN<32>,
    pub needs_id: bool,
}

/// The id under which the part of a deposit beyond an invoice's amount is parked.
pub fn excess_id(env: &Env, deposit: &BytesN<32>) -> BytesN<32> {
    let mut bytes = Bytes::from(deposit);
    bytes.extend_from_slice(b"excess");
    env.crypto().sha256(&bytes).to_bytes()
}

/// Checks that need no balance, so they run before any money moves.
pub fn check(env: &Env, config: &Config, d: &Deposit) {
    if !config.tokens.contains(&d.token) {
        panic_with_error!(env, Error::TokenNotAccepted);
    }
    if d.amount <= 0 {
        panic_with_error!(env, Error::InvalidAmount);
    }
    check_unused(env, &d.id);
}

pub fn pull(env: &Env, config: &Config, d: &Deposit) {
    TokenClient::new(env, &d.token).transfer(
        &config.intake,
        env.current_contract_address(),
        &d.amount,
    );
}

/// Records a checked deposit for a customer or an invoice, parking anything beyond the invoice.
pub fn receipt(env: &Env, config: &Config, d: Deposit, customer: u64) -> Receipt {
    if customer == 0 {
        panic_with_error!(env, Error::InvalidCustomer);
    }
    check_backed(env, &d);
    if customer < FIRST_INVOICE {
        return write_receipt(env, &d, customer, d.amount);
    }
    let mut invoice = invoice(env, customer);
    let due = invoice.amount - invoice.paid;
    if invoice.cancelled || due == 0 {
        panic_with_error!(env, Error::InvoiceClosed);
    }
    if invoice.token != d.token {
        panic_with_error!(env, Error::WrongToken);
    }
    let taken = d.amount.min(due);
    let extra = d.amount - taken;
    invoice.paid += taken;
    invoice.excess += extra;
    change_invoice(env, customer, &invoice);
    let r = write_receipt(env, &d, customer, taken);
    if extra > 0 {
        let id = excess_id(env, &d.id);
        check_unused(env, &id);
        let rest = Deposit {
            id,
            amount: extra,
            ..d
        };
        write_unclaimed(env, config, rest, Reason::Excess, Some(customer));
    }
    r
}

/// Records a checked deposit that matches nobody.
pub fn park(
    env: &Env,
    config: &Config,
    d: Deposit,
    reason: Reason,
    named: Option<u64>,
) -> Unclaimed {
    check_backed(env, &d);
    if let Some((id, mut invoice)) = named.and_then(|id| Some((id, store::invoice(env, id)?))) {
        if invoice.paid == invoice.amount && invoice.token == d.token {
            invoice.excess += d.amount;
            change_invoice(env, id, &invoice);
        }
    }
    write_unclaimed(env, config, d, reason, named)
}

pub fn invoice(env: &Env, id: u64) -> Invoice {
    store::invoice(env, id).unwrap_or_else(|| panic_with_error!(env, Error::InvoiceNotFound))
}

pub fn change_invoice(env: &Env, id: u64, i: &Invoice) {
    store::store_invoice(env, id, i);
    InvoiceChanged {
        invoice: id,
        paid: i.paid,
        excess: i.excess,
        cancelled: i.cancelled,
    }
    .publish(env);
}

/// An unclaimed deposit that is still held as unclaimed.
pub fn pending(env: &Env, deposit: &BytesN<32>) -> Unclaimed {
    let u = store::unclaimed(env, deposit)
        .unwrap_or_else(|| panic_with_error!(env, Error::UnclaimedNotFound));
    if u.state == State::Refunded {
        panic_with_error!(env, Error::AlreadyRefunded);
    }
    if u.state == State::Credited {
        panic_with_error!(env, Error::AlreadyCredited);
    }
    u
}

/// An unclaimed deposit nobody has claimed yet.
pub fn parked(env: &Env, deposit: &BytesN<32>) -> Unclaimed {
    let u = pending(env, deposit);
    if u.state != State::Parked {
        panic_with_error!(env, Error::NotParked);
    }
    u
}

/// A parked deposit that has not expired, so its sender may still put it toward an id.
pub fn creditable(env: &Env, deposit: &BytesN<32>) -> Unclaimed {
    let u = parked(env, deposit);
    if env.ledger().timestamp() >= u.expires_at {
        panic_with_error!(env, Error::Expired);
    }
    u
}

/// Releases a parked deposit and records the same money as a receipt under the same id.
pub fn credit(
    env: &Env,
    config: &Config,
    deposit: BytesN<32>,
    mut u: Unclaimed,
    customer: u64,
) -> Receipt {
    u.state = State::Credited;
    store::store_unclaimed(env, &deposit, &u);
    let mut t = store::totals(env, &u.token);
    t.credited += u.amount;
    store::store_totals(env, &u.token, &t);
    Credited {
        deposit: deposit.clone(),
        customer,
        amount: u.amount,
    }
    .publish(env);
    let d = Deposit {
        id: deposit,
        token: u.token,
        amount: u.amount,
        sender: u.sender,
        tx: u.tx,
        needs_id: u.needs_id,
    };
    receipt(env, config, d, customer)
}

pub fn start_claim(
    env: &Env,
    config: &Config,
    deposit: BytesN<32>,
    mut u: Unclaimed,
    refund_to: Option<String>,
) -> Unclaimed {
    let ready_at = env.ledger().timestamp() + config.window;
    u.state = State::Claimed;
    u.ready_at = Some(ready_at);
    u.refund_to = refund_to.clone();
    u.credit_to = None;
    store::store_unclaimed(env, &deposit, &u);
    Claimed {
        deposit,
        refund_to,
        ready_at,
    }
    .publish(env);
    u
}

/// Pays the recorded sender. A refund address only ever adds a customer id to that sender.
pub fn refund(env: &Env, deposit: BytesN<32>, mut u: Unclaimed) -> Unclaimed {
    u.state = State::Refunded;
    u.refunded_at = Some(env.ledger().timestamp());
    store::store_unclaimed(env, &deposit, &u);
    let mut t = store::totals(env, &u.token);
    t.refunded += u.amount;
    store::store_totals(env, &u.token, &t);
    let to = match &u.refund_to {
        Some(strkey) => MuxedAddress::from_string(strkey),
        None => u.sender.clone().into(),
    };
    TokenClient::new(env, &u.token).transfer(&env.current_contract_address(), to, &u.amount);
    Refunded {
        deposit,
        to: u.sender.clone(),
        refund_to: u.refund_to.clone(),
        token: u.token.clone(),
        amount: u.amount,
        tx: u.tx.clone(),
    }
    .publish(env);
    u
}

fn check_unused(env: &Env, deposit: &BytesN<32>) {
    if store::receipt(env, deposit).is_some() {
        panic_with_error!(env, Error::AlreadyReceipted);
    }
    if store::unclaimed(env, deposit).is_some() {
        panic_with_error!(env, Error::AlreadyParked);
    }
}

fn check_backed(env: &Env, d: &Deposit) {
    if d.amount > store::position(env, &d.token).unmatched {
        panic_with_error!(env, Error::NotBacked);
    }
}

fn write_receipt(env: &Env, d: &Deposit, customer: u64, amount: i128) -> Receipt {
    let r = Receipt {
        customer,
        token: d.token.clone(),
        amount,
        sender: d.sender.clone(),
        tx: d.tx.clone(),
        received_at: env.ledger().timestamp(),
        swept_at: None,
    };
    store::store_receipt(env, &d.id, &r);
    let mut t = store::totals(env, &d.token);
    t.receipted += amount;
    store::store_totals(env, &d.token, &t);
    Receipted {
        customer,
        deposit: d.id.clone(),
        token: d.token.clone(),
        amount,
        sender: d.sender.clone(),
        tx: d.tx.clone(),
    }
    .publish(env);
    r
}

fn write_unclaimed(
    env: &Env,
    config: &Config,
    d: Deposit,
    reason: Reason,
    named: Option<u64>,
) -> Unclaimed {
    let now = env.ledger().timestamp();
    let index = config.tokens.first_index_of(&d.token).unwrap();
    let u = Unclaimed {
        token: d.token.clone(),
        amount: d.amount,
        sender: d.sender.clone(),
        tx: d.tx.clone(),
        reason,
        named,
        needs_id: d.needs_id,
        needs_approval: d.amount >= config.limits.get_unchecked(index),
        approved: false,
        state: State::Parked,
        parked_at: now,
        expires_at: now + config.expiry,
        ready_at: None,
        refund_to: None,
        refunded_at: None,
        credit_to: None,
    };
    store::store_unclaimed(env, &d.id, &u);
    let mut t = store::totals(env, &d.token);
    t.parked += d.amount;
    store::store_totals(env, &d.token, &t);
    Parked {
        deposit: d.id,
        token: d.token,
        amount: d.amount,
        sender: d.sender,
        tx: d.tx,
        reason,
        named,
        needs_id: d.needs_id,
        expires_at: u.expires_at,
    }
    .publish(env);
    u
}
