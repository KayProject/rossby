# Collector contract interface

Source of truth: `contracts/collector/src/{lib,types,events}.rs`. Needs protocol 26 or later (testnet runs 30).
Arguments are listed in call order. `u64` and `i128` are bigint in JavaScript. `Option` is the value or void.
A struct is a map with the field names below. `Reason` and `State` are plain u32 values.

## Constructor

`__constructor(admin: Address, operator: Address, intake: Address, treasury: Address, tokens: Vec<Address>, limits: Vec<i128>, window: u64, expiry: u64)`

`InvalidConfig` when the lengths differ, a limit is 0 or less, window < 60, or expiry < 2 * window. Times are seconds.

## Functions that change state

| Function | Signer | Returns |
|---|---|---|
| `receipt(deposit: BytesN<32>, customer: u64, token: Address, amount: i128, sender: Address, tx: BytesN<32>, needs_id: bool)` | operator | Receipt |
| `collect(deposit, customer, token, amount, sender, tx, needs_id)` same types | intake | Receipt |
| `park(deposit: BytesN<32>, token: Address, amount: i128, sender: Address, tx: BytesN<32>, reason: Reason, named: Option<u64>, needs_id: bool)` | operator | Unclaimed |
| `collect_unclaimed(deposit, token, amount, sender, tx, reason, named, needs_id)` same types | intake | Unclaimed |
| `sweep(deposit: BytesN<32>)` | operator | Receipt |
| `claim(deposit: BytesN<32>)` | recorded sender | Unclaimed |
| `request_credit(deposit: BytesN<32>, customer: u64)` | recorded sender | Unclaimed |
| `accept_credit(deposit: BytesN<32>, customer: u64)` | operator | Receipt |
| `register_custodian(account: Address, voucher: Address)` | account | nothing |
| `vouch(deposit: BytesN<32>, refund_to: MuxedAddress)` | voucher registered for the recorded sender | Unclaimed |
| `challenge(deposit: BytesN<32>)` | admin | Unclaimed |
| `approve(deposit: BytesN<32>)` | admin | Unclaimed |
| `settle(deposit: BytesN<32>)` | anyone | Unclaimed |
| `expire(deposit: BytesN<32>)` | anyone | Unclaimed |
| `create_invoice(id: u64, token: Address, amount: i128)` | operator | Invoice |
| `cancel_invoice(id: u64)` | operator | Invoice |
| `set_operator(operator: Address)` | admin | nothing |
| `set_paused(paused: bool)` | admin | nothing |

`collect` and `collect_unclaimed`: the intake signature covers a nested `transfer(intake, collector, amount)` on the token.
`tx` is the original payment's transaction hash. `sender` and `account` are always base G or C addresses. `refund_to` is an M or W address passed as an ScAddress.

## Views

- `get_receipt(deposit) -> Option<Receipt>`
- `get_unclaimed(deposit) -> Option<Unclaimed>`
- `get_invoice(id: u64) -> Option<Invoice>`
- `get_custodian(account: Address) -> Option<Address>` (the voucher)
- `excess_id(deposit) -> BytesN<32>`: sha256 of the 32 deposit bytes followed by the ASCII bytes `excess`
- `position(token: Address) -> Position`
- `config() -> Config`
- `paused() -> bool`

## Types

- `Config { admin, operator, intake, treasury: Address, tokens: Vec<Address>, limits: Vec<i128>, window: u64, expiry: u64 }`
- `Receipt { customer: u64, token: Address, amount: i128, sender: Address, tx: BytesN<32>, received_at: u64, swept_at: Option<u64> }`
- `Unclaimed { token: Address, amount: i128, sender: Address, tx: BytesN<32>, reason: Reason, named: Option<u64>, needs_id: bool, needs_approval: bool, approved: bool, state: State, parked_at: u64, expires_at: u64, ready_at: Option<u64>, refund_to: Option<String>, refunded_at: Option<u64>, credit_to: Option<u64> }`
- `Invoice { token: Address, amount: i128, paid: i128, excess: i128, cancelled: bool, created_at: u64 }`
- `Position { balance, held, unmatched, receipted, swept, parked, refunded, credited: i128 }`
- `Reason`: NoId=1, UnknownId=2, InvoiceClosed=3, WrongToken=4, Excess=5
- `State`: Parked=1, Claimed=2, Challenged=3, Refunded=4, Credited=5

`held = receipted - swept + parked - refunded - credited`, `unmatched = balance - held`.
Customer ids are 1 to 999999999. Invoice ids start at 1000000000.

## Errors

| # | Name | When |
|---|---|---|
| 1 | TokenNotAccepted | token is not in the config |
| 2 | InvalidAmount | amount is 0 or less |
| 3 | AlreadyReceipted | deposit id already has a receipt |
| 4 | NotBacked | amount is more than the unmatched balance |
| 5 | ReceiptNotFound | sweep of an id with no receipt, including parked ids |
| 6 | AlreadySwept | |
| 7 | Paused | |
| 8 | InvalidCustomer | customer is 0 |
| 9 | AlreadyParked | deposit id already has an unclaimed record |
| 10 | InvalidConfig | constructor |
| 11 | InvalidInvoice | invoice id below 1000000000 |
| 12 | InvoiceExists | |
| 13 | InvoiceNotFound | |
| 14 | InvoiceClosed | paid or cancelled |
| 15 | WrongToken | accepted token, but not the invoice's |
| 16 | InvoiceHasPayments | cancel after a payment |
| 17 | UnclaimedNotFound | |
| 18 | NotParked | claim, vouch or credit when already claimed or challenged |
| 19 | NotClaimed | settle while parked; challenge while not claimed |
| 20 | AlreadyRefunded | any later step on a refunded deposit |
| 21 | NeedsCustomerId | claim on a needs_id deposit |
| 22 | CustodianNotFound | sender has no registered voucher |
| 23 | WrongAccount | refund_to is a different base account |
| 24 | MissingId | refund_to is a plain address |
| 25 | WindowClosed | challenge at or after ready_at |
| 26 | TooEarly | settle or expire before its time |
| 27 | NeedsApproval | settle of a large or challenged claim; expire of a needs_id deposit with no refund_to |
| 28 | NoCreditRequest | accept_credit with no request |
| 29 | CreditMismatch | accept_credit for a different number than requested |
| 30 | Expired | request_credit or accept_credit at or after expires_at |
| 31 | AlreadyCredited | any later step on a credited deposit |

## Events

Topic 0 is the event name as a symbol. Further topics follow in order. Data is a map with the listed keys.

| Topic 0 | Further topics | Data keys |
|---|---|---|
| `receipted` | customer u64, deposit | token, amount, sender, tx |
| `swept` | customer u64, deposit | token, amount |
| `parked` | deposit | token, amount, sender, tx, reason, named, needs_id, expires_at |
| `claimed` | deposit | refund_to, ready_at |
| `challenged` | deposit | empty map |
| `approved` | deposit | empty map |
| `refunded` | deposit | to, refund_to, token, amount, tx |
| `credit_requested` | deposit | customer |
| `credited` | deposit | customer, amount |
| `invoice_created` | invoice u64 | token, amount |
| `invoice_changed` | invoice u64 | paid, excess, cancelled |
| `custodian_registered` | account | voucher |
| `operator_changed` | | operator |
| `pause_changed` | | paused |

`refunded.to` is the base account and `refunded.refund_to` the M or W strkey (void for a plain refund). `tx` is the payment being refunded; the refund's own hash is the transaction that emitted the event.
`credited.amount` is the whole deposit. For an invoice, `receipted` may show less and a `parked` event the rest.

## Behaviour to rely on

- Settle works when `state` is Claimed or Challenged and either `approved`, or `state` is Claimed, now >= `ready_at` and not `needs_approval`.
- Expire works when now >= `expires_at`, now >= `ready_at` if set, and either not `needs_id`, or `refund_to` is set, or `approved`. It does not check `needs_approval`.
- Claim and vouch still work after `expires_at` until someone expires the deposit. They start a new window, which delays expire. They clear `credit_to`.
- Challenge works when `state` is Claimed and now < `ready_at`. It clears `approved`.
- Approve works in any state before Refunded or Credited, so also while Parked.
- Credit works when `state` is Parked and now < `expires_at`. A credited deposit has both a receipt and an unclaimed record under one id.
- `credit_to` stays on the record after a credit, or after a refund by expiry. Read `state` first.
- `invoice.excess` counts everything received beyond the amount and does not fall when the extra is refunded or credited.
- `needs_approval` compares the parked amount (for an excess, only the extra) with the token's limit.
- A payment to a paid or cancelled invoice fails `receipt` with InvoiceClosed; park it with reason InvoiceClosed and `named` set to the invoice.
