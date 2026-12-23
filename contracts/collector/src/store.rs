use crate::types::{Config, Error, Invoice, Position, Receipt, Unclaimed};
use soroban_sdk::{contracttype, panic_with_error, token::TokenClient, Address, BytesN, Env};

#[contracttype]
pub enum Key {
    Config,
    Paused,
    Totals(Address),
    Receipt(BytesN<32>),
    Unclaimed(BytesN<32>),
    Invoice(u64),
    Custodian(Address),
}

#[contracttype]
#[derive(Clone, Default)]
pub struct Totals {
    pub receipted: i128,
    pub swept: i128,
    pub parked: i128,
    pub refunded: i128,
    pub credited: i128,
}

pub fn config(env: &Env) -> Config {
    env.storage().instance().get(&Key::Config).unwrap()
}

pub fn store_config(env: &Env, config: &Config) {
    env.storage().instance().set(&Key::Config, config);
}

pub fn paused(env: &Env) -> bool {
    env.storage().instance().get(&Key::Paused).unwrap_or(false)
}

pub fn store_paused(env: &Env, paused: bool) {
    env.storage().instance().set(&Key::Paused, &paused);
}

/// The configuration, or an error while the contract is paused.
pub fn active(env: &Env) -> Config {
    if paused(env) {
        panic_with_error!(env, Error::Paused);
    }
    config(env)
}

pub fn receipt(env: &Env, deposit: &BytesN<32>) -> Option<Receipt> {
    env.storage()
        .persistent()
        .get(&Key::Receipt(deposit.clone()))
}

pub fn store_receipt(env: &Env, deposit: &BytesN<32>, r: &Receipt) {
    env.storage()
        .persistent()
        .set(&Key::Receipt(deposit.clone()), r);
}

pub fn unclaimed(env: &Env, deposit: &BytesN<32>) -> Option<Unclaimed> {
    env.storage()
        .persistent()
        .get(&Key::Unclaimed(deposit.clone()))
}

pub fn store_unclaimed(env: &Env, deposit: &BytesN<32>, u: &Unclaimed) {
    env.storage()
        .persistent()
        .set(&Key::Unclaimed(deposit.clone()), u);
}

pub fn invoice(env: &Env, id: u64) -> Option<Invoice> {
    env.storage().persistent().get(&Key::Invoice(id))
}

pub fn store_invoice(env: &Env, id: u64, i: &Invoice) {
    env.storage().persistent().set(&Key::Invoice(id), i);
}

pub fn custodian(env: &Env, account: &Address) -> Option<Address> {
    env.storage()
        .persistent()
        .get(&Key::Custodian(account.clone()))
}

pub fn store_custodian(env: &Env, account: &Address, voucher: &Address) {
    env.storage()
        .persistent()
        .set(&Key::Custodian(account.clone()), voucher);
}

pub fn totals(env: &Env, token: &Address) -> Totals {
    env.storage()
        .persistent()
        .get(&Key::Totals(token.clone()))
        .unwrap_or_default()
}

pub fn store_totals(env: &Env, token: &Address, t: &Totals) {
    env.storage()
        .persistent()
        .set(&Key::Totals(token.clone()), t);
}

pub fn position(env: &Env, token: &Address) -> Position {
    let t = totals(env, token);
    let balance = TokenClient::new(env, token).balance(&env.current_contract_address());
    let held = t.receipted - t.swept + t.parked - t.refunded - t.credited;
    Position {
        balance,
        held,
        unmatched: balance - held,
        receipted: t.receipted,
        swept: t.swept,
        parked: t.parked,
        refunded: t.refunded,
        credited: t.credited,
    }
}
