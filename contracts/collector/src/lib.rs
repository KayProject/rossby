#![no_std]
#![allow(clippy::too_many_arguments)]
//! Holds deposits. Money with a known customer or invoice gets a receipt and is swept to a fixed
//! treasury. Money without one is parked, and only its sender can direct it: back to the sending account,
//! or toward a customer or invoice.
//! Storage lifetimes are renewed from outside.

mod books;
mod events;
mod store;
mod types;

#[cfg(test)]
mod test;

pub use events::*;
pub use types::*;

use books::Deposit;
use soroban_sdk::{
    contract, contractimpl, panic_with_error, token::TokenClient, Address, BytesN, Env,
    MuxedAddress, Vec,
};

#[contract]
pub struct Collector;

#[contractimpl]
impl Collector {
    pub fn __constructor(
        env: Env,
        admin: Address,
        operator: Address,
        intake: Address,
        treasury: Address,
        tokens: Vec<Address>,
        limits: Vec<i128>,
        window: u64,
        expiry: u64,
    ) {
        if tokens.len() != limits.len()
            || limits.iter().any(|limit| limit <= 0)
            || window < 60
            || expiry / 2 < window
        {
            panic_with_error!(&env, Error::InvalidConfig);
        }
        let config = Config {
            admin,
            operator,
            intake,
            treasury,
            tokens,
            limits,
            window,
            expiry,
        };
        store::store_config(&env, &config);
        store::store_paused(&env, false);
    }

    /// Records a deposit already on this contract for a customer or an open invoice.
    /// Anything beyond the invoice's amount is parked under `excess_id(deposit)`.
    pub fn receipt(
        env: Env,
        deposit: BytesN<32>,
        customer: u64,
        token: Address,
        amount: i128,
        sender: Address,
        tx: BytesN<32>,
        needs_id: bool,
    ) -> Receipt {
        let config = store::active(&env);
        config.operator.require_auth();
        let d = Deposit {
            id: deposit,
            token,
            amount,
            sender,
            tx,
            needs_id,
        };
        books::check(&env, &config, &d);
        books::receipt(&env, &config, d, customer)
    }

    /// `receipt`, after moving the money in from the intake account.
    pub fn collect(
        env: Env,
        deposit: BytesN<32>,
        customer: u64,
        token: Address,
        amount: i128,
        sender: Address,
        tx: BytesN<32>,
        needs_id: bool,
    ) -> Receipt {
        let config = store::active(&env);
        config.intake.require_auth();
        let d = Deposit {
            id: deposit,
            token,
            amount,
            sender,
            tx,
            needs_id,
        };
        books::check(&env, &config, &d);
        books::pull(&env, &config, &d);
        books::receipt(&env, &config, d, customer)
    }

    /// Records a deposit already on this contract that matches nobody.
    pub fn park(
        env: Env,
        deposit: BytesN<32>,
        token: Address,
        amount: i128,
        sender: Address,
        tx: BytesN<32>,
        reason: Reason,
        named: Option<u64>,
        needs_id: bool,
    ) -> Unclaimed {
        let config = store::active(&env);
        config.operator.require_auth();
        let d = Deposit {
            id: deposit,
            token,
            amount,
            sender,
            tx,
            needs_id,
        };
        books::check(&env, &config, &d);
        books::park(&env, &config, d, reason, named)
    }

    /// `park`, after moving the money in from the intake account.
    pub fn collect_unclaimed(
        env: Env,
        deposit: BytesN<32>,
        token: Address,
        amount: i128,
        sender: Address,
        tx: BytesN<32>,
        reason: Reason,
        named: Option<u64>,
        needs_id: bool,
    ) -> Unclaimed {
        let config = store::active(&env);
        config.intake.require_auth();
        let d = Deposit {
            id: deposit,
            token,
            amount,
            sender,
            tx,
            needs_id,
        };
        books::check(&env, &config, &d);
        books::pull(&env, &config, &d);
        books::park(&env, &config, d, reason, named)
    }

    /// Sends one receipted deposit to the treasury, once.
    pub fn sweep(env: Env, deposit: BytesN<32>) -> Receipt {
        let config = store::active(&env);
        config.operator.require_auth();
        let mut r = store::receipt(&env, &deposit)
            .unwrap_or_else(|| panic_with_error!(&env, Error::ReceiptNotFound));
        if r.swept_at.is_some() {
            panic_with_error!(&env, Error::AlreadySwept);
        }
        r.swept_at = Some(env.ledger().timestamp());
        store::store_receipt(&env, &deposit, &r);
        let mut t = store::totals(&env, &r.token);
        t.swept += r.amount;
        store::store_totals(&env, &r.token, &t);
        TokenClient::new(&env, &r.token).transfer(
            &env.current_contract_address(),
            &config.treasury,
            &r.amount,
        );
        Swept {
            customer: r.customer,
            deposit,
            token: r.token.clone(),
            amount: r.amount,
        }
        .publish(&env);
        r
    }

    /// The recorded sender asks for the money back.
    pub fn claim(env: Env, deposit: BytesN<32>) -> Unclaimed {
        let config = store::active(&env);
        let u = books::parked(&env, &deposit);
        u.sender.require_auth();
        if u.needs_id {
            panic_with_error!(&env, Error::NeedsCustomerId);
        }
        books::start_claim(&env, &config, deposit, u, None)
    }

    /// The recorded sender asks for the money to count toward a customer or an invoice.
    /// Asking again replaces the number.
    pub fn request_credit(env: Env, deposit: BytesN<32>, customer: u64) -> Unclaimed {
        store::active(&env);
        let mut u = books::creditable(&env, &deposit);
        u.sender.require_auth();
        if customer == 0 {
            panic_with_error!(&env, Error::InvalidCustomer);
        }
        u.credit_to = Some(customer);
        store::store_unclaimed(&env, &deposit, &u);
        CreditRequested { deposit, customer }.publish(&env);
        u
    }

    /// Turns a deposit into a receipt for the id its sender asked for.
    pub fn accept_credit(env: Env, deposit: BytesN<32>, customer: u64) -> Receipt {
        let config = store::active(&env);
        config.operator.require_auth();
        let u = books::creditable(&env, &deposit);
        match u.credit_to {
            None => panic_with_error!(&env, Error::NoCreditRequest),
            Some(asked) if asked != customer => panic_with_error!(&env, Error::CreditMismatch),
            Some(_) => books::credit(&env, &config, deposit, u, customer),
        }
    }

    /// Names, or replaces, the key that may add customer ids to refunds sent to `account`.
    pub fn register_custodian(env: Env, account: Address, voucher: Address) {
        store::active(&env);
        account.require_auth();
        store::store_custodian(&env, &account, &voucher);
        CustodianRegistered { account, voucher }.publish(&env);
    }

    /// The sender's registered voucher says which of its customers the money belongs to.
    pub fn vouch(env: Env, deposit: BytesN<32>, refund_to: MuxedAddress) -> Unclaimed {
        let config = store::active(&env);
        let u = books::parked(&env, &deposit);
        store::custodian(&env, &u.sender)
            .unwrap_or_else(|| panic_with_error!(&env, Error::CustodianNotFound))
            .require_auth();
        if refund_to.address() != u.sender {
            panic_with_error!(&env, Error::WrongAccount);
        }
        if refund_to.id().is_none() {
            panic_with_error!(&env, Error::MissingId);
        }
        books::start_claim(&env, &config, deposit, u, Some(refund_to.to_strkey()))
    }

    /// Holds a claim until the admin approves it or the deposit expires. Clears any approval.
    pub fn challenge(env: Env, deposit: BytesN<32>) -> Unclaimed {
        store::config(&env).admin.require_auth();
        let mut u = books::pending(&env, &deposit);
        if u.state != State::Claimed {
            panic_with_error!(&env, Error::NotClaimed);
        }
        if !before_ready(&env, &u) {
            panic_with_error!(&env, Error::WindowClosed);
        }
        u.state = State::Challenged;
        u.approved = false;
        store::store_unclaimed(&env, &deposit, &u);
        Challenged { deposit }.publish(&env);
        u
    }

    /// Lets a claim settle at once, and lets a deposit that needs a customer id expire without one.
    pub fn approve(env: Env, deposit: BytesN<32>) -> Unclaimed {
        store::config(&env).admin.require_auth();
        let mut u = books::pending(&env, &deposit);
        u.approved = true;
        store::store_unclaimed(&env, &deposit, &u);
        Approved { deposit }.publish(&env);
        u
    }

    /// Pays a claim that is approved or whose window has passed. Anyone may call it.
    pub fn settle(env: Env, deposit: BytesN<32>) -> Unclaimed {
        store::active(&env);
        let u = books::pending(&env, &deposit);
        if u.state == State::Parked {
            panic_with_error!(&env, Error::NotClaimed);
        }
        if !u.approved {
            if u.needs_approval || u.state == State::Challenged {
                panic_with_error!(&env, Error::NeedsApproval);
            }
            if before_ready(&env, &u) {
                panic_with_error!(&env, Error::TooEarly);
            }
        }
        books::refund(&env, deposit, u)
    }

    /// Returns a deposit nobody settled in time. Anyone may call it.
    pub fn expire(env: Env, deposit: BytesN<32>) -> Unclaimed {
        store::active(&env);
        let u = books::pending(&env, &deposit);
        if env.ledger().timestamp() < u.expires_at || before_ready(&env, &u) {
            panic_with_error!(&env, Error::TooEarly);
        }
        if u.needs_id && u.refund_to.is_none() && !u.approved {
            panic_with_error!(&env, Error::NeedsApproval);
        }
        books::refund(&env, deposit, u)
    }

    pub fn create_invoice(env: Env, id: u64, token: Address, amount: i128) -> Invoice {
        let config = store::active(&env);
        config.operator.require_auth();
        if id < FIRST_INVOICE {
            panic_with_error!(&env, Error::InvalidInvoice);
        }
        if !config.tokens.contains(&token) {
            panic_with_error!(&env, Error::TokenNotAccepted);
        }
        if amount <= 0 {
            panic_with_error!(&env, Error::InvalidAmount);
        }
        if store::invoice(&env, id).is_some() {
            panic_with_error!(&env, Error::InvoiceExists);
        }
        let invoice = Invoice {
            token: token.clone(),
            amount,
            paid: 0,
            excess: 0,
            cancelled: false,
            created_at: env.ledger().timestamp(),
        };
        store::store_invoice(&env, id, &invoice);
        InvoiceCreated {
            invoice: id,
            token,
            amount,
        }
        .publish(&env);
        invoice
    }

    /// Closes an invoice that has received nothing.
    pub fn cancel_invoice(env: Env, id: u64) -> Invoice {
        store::active(&env).operator.require_auth();
        let mut invoice = books::invoice(&env, id);
        if invoice.cancelled {
            panic_with_error!(&env, Error::InvoiceClosed);
        }
        if invoice.paid > 0 {
            panic_with_error!(&env, Error::InvoiceHasPayments);
        }
        invoice.cancelled = true;
        books::change_invoice(&env, id, &invoice);
        invoice
    }

    pub fn set_operator(env: Env, operator: Address) {
        let mut config = store::config(&env);
        config.admin.require_auth();
        config.operator = operator.clone();
        store::store_config(&env, &config);
        OperatorChanged { operator }.publish(&env);
    }

    /// Pausing stops everything except `challenge`, `approve`, `set_operator` and `set_paused`.
    pub fn set_paused(env: Env, paused: bool) {
        store::config(&env).admin.require_auth();
        store::store_paused(&env, paused);
        PauseChanged { paused }.publish(&env);
    }

    pub fn get_receipt(env: Env, deposit: BytesN<32>) -> Option<Receipt> {
        store::receipt(&env, &deposit)
    }

    pub fn get_unclaimed(env: Env, deposit: BytesN<32>) -> Option<Unclaimed> {
        store::unclaimed(&env, &deposit)
    }

    pub fn get_invoice(env: Env, id: u64) -> Option<Invoice> {
        store::invoice(&env, id)
    }

    /// The voucher registered for an account.
    pub fn get_custodian(env: Env, account: Address) -> Option<Address> {
        store::custodian(&env, &account)
    }

    /// The id that holds the part of a deposit beyond an invoice's amount.
    pub fn excess_id(env: Env, deposit: BytesN<32>) -> BytesN<32> {
        books::excess_id(&env, &deposit)
    }

    pub fn position(env: Env, token: Address) -> Position {
        store::position(&env, &token)
    }

    pub fn config(env: Env) -> Config {
        store::config(&env)
    }

    pub fn paused(env: Env) -> bool {
        store::paused(&env)
    }
}

fn before_ready(env: &Env, u: &Unclaimed) -> bool {
    u.ready_at.is_some_and(|at| env.ledger().timestamp() < at)
}
