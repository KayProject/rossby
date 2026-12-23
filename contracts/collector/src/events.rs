use crate::types::Reason;
use soroban_sdk::{contractevent, Address, BytesN, String};

#[contractevent]
pub struct Receipted {
    #[topic]
    pub customer: u64,
    #[topic]
    pub deposit: BytesN<32>,
    pub token: Address,
    pub amount: i128,
    pub sender: Address,
    pub tx: BytesN<32>,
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
pub struct Parked {
    #[topic]
    pub deposit: BytesN<32>,
    pub token: Address,
    pub amount: i128,
    pub sender: Address,
    pub tx: BytesN<32>,
    pub reason: Reason,
    pub named: Option<u64>,
    pub needs_id: bool,
    pub expires_at: u64,
}

#[contractevent]
pub struct Claimed {
    #[topic]
    pub deposit: BytesN<32>,
    pub refund_to: Option<String>,
    pub ready_at: u64,
}

#[contractevent]
pub struct Challenged {
    #[topic]
    pub deposit: BytesN<32>,
}

#[contractevent]
pub struct Approved {
    #[topic]
    pub deposit: BytesN<32>,
}

#[contractevent]
pub struct Refunded {
    #[topic]
    pub deposit: BytesN<32>,
    pub to: Address,
    /// The M or W address paid, when the refund carried a customer id.
    pub refund_to: Option<String>,
    pub token: Address,
    pub amount: i128,
    /// The payment being refunded.
    pub tx: BytesN<32>,
}

#[contractevent]
pub struct CreditRequested {
    #[topic]
    pub deposit: BytesN<32>,
    pub customer: u64,
}

#[contractevent]
pub struct Credited {
    #[topic]
    pub deposit: BytesN<32>,
    pub customer: u64,
    pub amount: i128,
}

#[contractevent]
pub struct InvoiceCreated {
    #[topic]
    pub invoice: u64,
    pub token: Address,
    pub amount: i128,
}

#[contractevent]
pub struct InvoiceChanged {
    #[topic]
    pub invoice: u64,
    pub paid: i128,
    pub excess: i128,
    pub cancelled: bool,
}

#[contractevent]
pub struct CustodianRegistered {
    #[topic]
    pub account: Address,
    pub voucher: Address,
}

#[contractevent]
pub struct OperatorChanged {
    pub operator: Address,
}

#[contractevent]
pub struct PauseChanged {
    pub paused: bool,
}
