#![no_std]
//! Holds customer deposits, records one receipt per deposit, and sweeps each to a fixed treasury.
//! Storage lifetimes are renewed from outside, so a deposit never pays rent for the contract's code.

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, token::TokenClient, Address,
    BytesN, Env, Vec,
};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    TokenNotAccepted = 1,
    InvalidAmount = 2,
    AlreadyReceipted = 3,
    NotBacked = 4,
    ReceiptNotFound = 5,
    AlreadySwept = 6,
    Paused = 7,
    InvalidCustomer = 8,
}

/// Addresses fixed when the contract is deployed, except the operator, which the admin can rotate.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    pub admin: Address,
    pub operator: Address,
    /// The classic account behind the M addresses.
    pub intake: Address,
    pub treasury: Address,
    pub tokens: Vec<Address>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Receipt {
    pub customer: u64,
    pub token: Address,
    pub amount: i128,
    pub sender: Address,
    pub received_at: u64,
    pub swept_at: Option<u64>,
}

/// One token's books. `balance` is read from the token; `unmatched` is what no receipt covers yet.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Position {
    pub balance: i128,
    pub held: i128,
    pub unmatched: i128,
    pub receipted: i128,
    pub swept: i128,
}

#[contracttype]
#[derive(Clone, Debug, Default, Eq, PartialEq)]
struct Totals {
    receipted: i128,
    swept: i128,
}

#[contracttype]
enum Key {
    Config,
    Paused,
    Totals(Address),
    Receipt(BytesN<32>),
}

#[contractevent]
pub struct Receipted {
    #[topic]
    pub customer: u64,
    #[topic]
    pub deposit: BytesN<32>,
    pub token: Address,
    pub amount: i128,
    pub sender: Address,
}

#[contractevent]
pub struct Swept {
    #[topic]
    pub customer: u64,
    #[topic]
    pub deposit: BytesN<32>,
    pub token: Address,
    pub amount: i128,
}

#[contractevent]
pub struct Returned {
    #[topic]
    pub to: Address,
    pub token: Address,
    pub amount: i128,
}

#[contractevent]
pub struct OperatorChanged {
    pub operator: Address,
}

#[contractevent]
pub struct PauseChanged {
    pub paused: bool,
}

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
    ) {
        let config = Config { admin, operator, intake, treasury, tokens };
        env.storage().instance().set(&Key::Config, &config);
        env.storage().instance().set(&Key::Paused, &false);
    }

    /// Records a deposit that already sits on this contract. The amount must be covered by unmatched balance.
    pub fn receipt(env: Env, deposit: BytesN<32>, customer: u64, token: Address, amount: i128, sender: Address) -> Receipt {
        let config = active(&env);
        config.operator.require_auth();
        record(&env, &config, deposit, customer, token, amount, sender)
    }

    /// Moves a deposit from the intake account to this contract and records it, in one transaction.
    pub fn collect(env: Env, deposit: BytesN<32>, customer: u64, token: Address, amount: i128, sender: Address) -> Receipt {
        let config = active(&env);
        config.intake.require_auth();
        check(&env, &config, &deposit, customer, &token, amount);
        TokenClient::new(&env, &token).transfer(&config.intake, &env.current_contract_address(), &amount);
        record(&env, &config, deposit, customer, token, amount, sender)
    }

    /// Sends one receipted deposit to the treasury, once.
    pub fn sweep(env: Env, deposit: BytesN<32>) -> Receipt {
        let config = active(&env);
        config.operator.require_auth();
        let key = Key::Receipt(deposit.clone());
        let mut r: Receipt =
            env.storage().persistent().get(&key).unwrap_or_else(|| panic_with_error!(&env, Error::ReceiptNotFound));
        if r.swept_at.is_some() {
            panic_with_error!(&env, Error::AlreadySwept);
        }
        r.swept_at = Some(env.ledger().timestamp());
        store_receipt(&env, &key, &r);
        let mut t = totals(&env, &r.token);
        t.swept += r.amount;
        store_totals(&env, &r.token, &t);
        TokenClient::new(&env, &r.token).transfer(&env.current_contract_address(), &config.treasury, &r.amount);
        Swept { customer: r.customer, deposit, token: r.token.clone(), amount: r.amount }.publish(&env);
        r
    }

    /// Sends back money no receipt covers. Receipted deposits cannot be touched.
    pub fn return_unmatched(env: Env, token: Address, to: Address, amount: i128) {
        let config = config(&env);
        config.admin.require_auth();
        if amount <= 0 {
            panic_with_error!(&env, Error::InvalidAmount);
        }
        if amount > position(&env, &token).unmatched {
            panic_with_error!(&env, Error::NotBacked);
        }
        TokenClient::new(&env, &token).transfer(&env.current_contract_address(), &to, &amount);
        Returned { to, token, amount }.publish(&env);
    }

    pub fn set_operator(env: Env, operator: Address) {
        let mut config = config(&env);
        config.admin.require_auth();
        config.operator = operator.clone();
        env.storage().instance().set(&Key::Config, &config);
        OperatorChanged { operator }.publish(&env);
    }

    pub fn set_paused(env: Env, paused: bool) {
        config(&env).admin.require_auth();
        env.storage().instance().set(&Key::Paused, &paused);
        PauseChanged { paused }.publish(&env);
    }

    pub fn get_receipt(env: Env, deposit: BytesN<32>) -> Option<Receipt> {
        env.storage().persistent().get(&Key::Receipt(deposit))
    }

    pub fn position(env: Env, token: Address) -> Position {
        position(&env, &token)
    }

    pub fn config(env: Env) -> Config {
        config(&env)
    }

    pub fn paused(env: Env) -> bool {
        env.storage().instance().get(&Key::Paused).unwrap_or(false)
    }
}

fn config(env: &Env) -> Config {
    env.storage().instance().get(&Key::Config).unwrap()
}

fn active(env: &Env) -> Config {
    if env.storage().instance().get(&Key::Paused).unwrap_or(false) {
        panic_with_error!(env, Error::Paused);
    }
    config(env)
}

fn totals(env: &Env, token: &Address) -> Totals {
    env.storage().persistent().get(&Key::Totals(token.clone())).unwrap_or_default()
}

fn store_totals(env: &Env, token: &Address, t: &Totals) {
    env.storage().persistent().set(&Key::Totals(token.clone()), t);
}

fn store_receipt(env: &Env, key: &Key, r: &Receipt) {
    env.storage().persistent().set(key, r);
}

fn position(env: &Env, token: &Address) -> Position {
    let t = totals(env, token);
    let balance = TokenClient::new(env, token).balance(&env.current_contract_address());
    let held = t.receipted - t.swept;
    Position { balance, held, unmatched: balance - held, receipted: t.receipted, swept: t.swept }
}

fn check(env: &Env, config: &Config, deposit: &BytesN<32>, customer: u64, token: &Address, amount: i128) {
    if !config.tokens.contains(token) {
        panic_with_error!(env, Error::TokenNotAccepted);
    }
    if amount <= 0 {
        panic_with_error!(env, Error::InvalidAmount);
    }
    if customer == 0 {
        panic_with_error!(env, Error::InvalidCustomer);
    }
    if env.storage().persistent().has(&Key::Receipt(deposit.clone())) {
        panic_with_error!(env, Error::AlreadyReceipted);
    }
}

fn record(
    env: &Env,
    config: &Config,
    deposit: BytesN<32>,
    customer: u64,
    token: Address,
    amount: i128,
    sender: Address,
) -> Receipt {
    check(env, config, &deposit, customer, &token, amount);
    if amount > position(env, &token).unmatched {
        panic_with_error!(env, Error::NotBacked);
    }
    let r = Receipt {
        customer,
        token: token.clone(),
        amount,
        sender: sender.clone(),
        received_at: env.ledger().timestamp(),
        swept_at: None,
    };
    store_receipt(env, &Key::Receipt(deposit.clone()), &r);
    let mut t = totals(env, &token);
    t.receipted += amount;
    store_totals(env, &token, &t);
    Receipted { customer, deposit, token, amount, sender }.publish(env);
    r
}

#[cfg(test)]
mod test;
