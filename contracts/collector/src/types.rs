use soroban_sdk::{contracterror, contracttype, Address, BytesN, String, Vec};

/// Ids from here up name invoices; ids below name customers.
pub const FIRST_INVOICE: u64 = 1_000_000_000;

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
    AlreadyParked = 9,
    InvalidConfig = 10,
    InvalidInvoice = 11,
    InvoiceExists = 12,
    InvoiceNotFound = 13,
    InvoiceClosed = 14,
    WrongToken = 15,
    InvoiceHasPayments = 16,
    UnclaimedNotFound = 17,
    NotParked = 18,
    NotClaimed = 19,
    AlreadyRefunded = 20,
    NeedsCustomerId = 21,
    CustodianNotFound = 22,
    WrongAccount = 23,
    MissingId = 24,
    WindowClosed = 25,
    TooEarly = 26,
    NeedsApproval = 27,
    NoCreditRequest = 28,
    CreditMismatch = 29,
    Expired = 30,
    AlreadyCredited = 31,
}

/// Fixed when the contract is deployed, except the operator, which the admin can rotate.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    pub admin: Address,
    pub operator: Address,
    /// The classic account behind the M addresses.
    pub intake: Address,
    pub treasury: Address,
    pub tokens: Vec<Address>,
    /// Parallel to `tokens`: refunds of this much or more need the admin's approval.
    pub limits: Vec<i128>,
    /// Seconds between a claim and its settlement.
    pub window: u64,
    /// Seconds after parking when money goes back without a claim.
    pub expiry: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Receipt {
    /// A customer id, or an invoice id.
    pub customer: u64,
    pub token: Address,
    pub amount: i128,
    pub sender: Address,
    /// The payment that brought the money in.
    pub tx: BytesN<32>,
    pub received_at: u64,
    pub swept_at: Option<u64>,
}

/// Why a deposit could not be matched.
#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Reason {
    NoId = 1,
    UnknownId = 2,
    /// Paid or cancelled.
    InvoiceClosed = 3,
    /// An accepted token, but not the invoice's.
    WrongToken = 4,
    Excess = 5,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum State {
    Parked = 1,
    Claimed = 2,
    Challenged = 3,
    Refunded = 4,
    /// Turned into a receipt under the same deposit id.
    Credited = 5,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Unclaimed {
    pub token: Address,
    pub amount: i128,
    pub sender: Address,
    pub tx: BytesN<32>,
    pub reason: Reason,
    /// The id the payment carried, if any.
    pub named: Option<u64>,
    /// The sender is shared by many customers, so a refund must carry a customer id.
    pub needs_id: bool,
    pub needs_approval: bool,
    pub approved: bool,
    pub state: State,
    pub parked_at: u64,
    pub expires_at: u64,
    pub ready_at: Option<u64>,
    /// M or W strkey. None pays the plain sender.
    pub refund_to: Option<String>,
    pub refunded_at: Option<u64>,
    /// The customer or invoice the sender asked this money to count toward.
    pub credit_to: Option<u64>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Invoice {
    pub token: Address,
    pub amount: i128,
    pub paid: i128,
    /// Everything received beyond the amount, whether or not it has gone back.
    pub excess: i128,
    pub cancelled: bool,
    pub created_at: u64,
}

/// One token's books. `balance` is read from the token; `unmatched` is what no record covers yet.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Position {
    pub balance: i128,
    pub held: i128,
    pub unmatched: i128,
    pub receipted: i128,
    pub swept: i128,
    pub parked: i128,
    pub refunded: i128,
    pub credited: i128,
}
