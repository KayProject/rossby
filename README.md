# Rossby

Rossby handles payments that reach a Stellar business address without saying who they are from. Payments it can match are credited to a customer or an invoice. The rest are set aside in a contract, each with a public record, until the sender takes the money back or puts it toward their own account.

It runs on Stellar testnet with test money.

## The problem

Exchanges, wallets and payment companies often give every customer the same Stellar address and tell payments apart by a number attached to each one. People forget the number, mistype it, or pay an invoice that is already closed. The money still arrives, and someone has to work out whose it is, check that the person asking for it really sent it, and return it by hand.

Refunds to exchanges are harder. An exchange sends from one account shared by all its customers, so a refund to that account without a customer number creates the same problem on the other side.

## How it works

```mermaid
flowchart TD
  P[Payment arrives] --> W{Does its number match a customer or open invoice?}
  W -- yes --> R[Receipt on the contract] --> T[Moved to the treasury]
  W -- no --> K[Parked with a public record]
  K -- sender signs a claim --> D[Waiting period]
  K -- exchange confirms its customer --> D
  D --> B[Back to the sender]
  K -- sender asks for credit --> C[Operator accepts the same number]
  C --> R
  K -- time runs out --> B
```

A watcher reads token transfers to the contract and to the intake account from Stellar RPC. It takes the customer or invoice number from the payment, then records a receipt or parks the money. Payments can carry the number in a `W` address (a contract address with a number inside), an `M` address (an account address with a number inside) or a numeric memo.

**Send it back.** The account that sent the payment signs a claim. After a waiting period, anyone can trigger the refund, and it can only go to that account.

**Use it for my account or invoice.** The same account signs a request naming its customer or invoice number. The operator accepts exactly that number, and the payment becomes a normal receipt.

**Invoices.** Each invoice has its own `W` address. A payment settles what is due, and anything extra is parked for the sender under its own id.

**Exchanges.** An exchange registers a key that can confirm its customers. That key names the customer, and the refund goes back to the exchange's account with the customer number attached.

## Safety rules

The contract enforces these:

- Unmatched money goes back to its recorded sender, or to the receiver when that sender signs for it. No other destination exists.
- Only the recorded sender can ask for credit. The operator can accept only the number the sender signed.
- An exchange's confirmation key can add a customer number to a refund. It cannot change the account the refund goes to.
- A deposit id is used once, so a payment cannot be receipted twice or refunded twice.
- Recorded amounts can never add up to more than the contract holds.
- A claimed refund at or above a token's limit needs the admin's approval. After the expiry date it can go back to the sender without it.
- The admin can challenge a claim during the waiting period. A challenge delays a refund and cannot redirect it.
- Parked money that nobody claims can be returned to its sender by anyone once it expires. If the sender is a known exchange and no customer number was given, the admin has to approve that return.
- Pausing stops payments, claims, refunds and sweeps. Challenges and approvals still work.

## What is trusted

A Stellar contract cannot see the payments sent to it, so the operator reports each one: the sender, the amount, the original transaction and any customer number. A dishonest operator could report the wrong sender.

That report can be checked by anyone. Every record names the original transaction, and the public payment page reads that transaction from Horizon in the visitor's browser and compares the sender, amount and token with the record. A difference is shown on the page.

The operator also decides which accounts are treated as exchanges, and the admin holds the approval, challenge and pause powers listed above.

## Run it

You need Node 24 or later. The contract is already compiled in `contracts/wasm`, so Rust is only needed to change or test it.

```bash
npm install
npm run demo
```

The first run creates testnet accounts, a test dollar and a contract, which takes about a minute. Later runs reuse them. When the terminal says Rossby is running, open http://127.0.0.1:4320. Press Ctrl+C to stop, and use `npm run demo -- --fresh` to start again with a new contract.

### Two-minute walkthrough

1. Open http://127.0.0.1:4320/operator. Under Send a test payment, choose No number and send it.
2. Open the payment when it appears in the unclaimed list. Its timeline links to the original transaction, and the page compares the record with that transaction on Stellar.
3. Copy the original transaction hash, paste it at `/claim`, choose Send it back and sign with Use the demo account. The demo's waiting period is two minutes.
4. While that runs, create an invoice at `/invoices` and send another payment with no number, for the invoice's amount. Find it at `/claim`, choose Use it for my account or invoice and enter the invoice number. The invoice changes to paid.
5. Return to the first payment. When its waiting period ends the watcher sends the refund by itself, and the timeline links to the refund transaction.

To try an exchange refund, send a payment of the kind From an exchange and confirm its customer at `/custodian`. Unclaimed demo payments go back to their sender by themselves after ten minutes. Exchange payments wait for a customer number or the admin's approval.

## Tests

```bash
npm run contract:test
npm run scripts:test
npm run typecheck -w web
npm test -w web
```

## Proof on testnet

`npm run verify` checks a deployment's recorded transactions, contract records and refusals against the public ledger. It needs no keys and sends nothing.

<!-- proof:start -->
<!-- proof:end -->

## Contract functions

| Function | Who signs | What it does |
|---|---|---|
| `receipt`, `collect` | operator, intake | Credit a payment to a customer or invoice. `collect` first moves the money in from the intake account |
| `park`, `collect_unclaimed` | operator, intake | Set aside a payment that could not be matched |
| `sweep` | operator | Move a credited payment to the treasury |
| `claim` | recorded sender | Ask for the money back |
| `request_credit` | recorded sender | Ask for the money to count toward a customer or invoice number |
| `accept_credit` | operator | Accept that request, for the same number |
| `register_custodian` | exchange account | Choose the key that confirms the exchange's customers |
| `vouch` | exchange's key | Confirm the customer and start a refund that carries their number |
| `challenge` | admin | Hold a claim during its waiting period |
| `approve` | admin | Approve a large, challenged or unconfirmed exchange refund |
| `settle` | anyone | Pay a refund that is ready |
| `expire` | anyone | Return money that nobody claimed in time |
| `create_invoice`, `cancel_invoice` | operator | Manage invoices. An invoice can be cancelled only before anything is paid |
| `set_operator`, `set_paused` | admin | Replace the operator, or pause and resume |

Read-only functions: `get_receipt`, `get_unclaimed`, `get_invoice`, `get_custodian`, `excess_id`, `position`, `config` and `paused`. The full interface, with types, events and errors, is in [contracts/INTERFACE.md](contracts/INTERFACE.md).

## Configuration

| Setting | Default | Meaning |
|---|---|---|
| `ROSSBY_DEPLOYMENT` | `deployments/local.json` | Contract addresses and network endpoints |
| `ROSSBY_DB` | `.demo/rossby.db` | SQLite file used by the watcher and the site |
| `ROSSBY_DEMO` | off | `1` turns on the demo and operator routes, which sign with the demo keys. `npm run demo` sets it |
| `ROSSBY_CUSTOMERS` | `1001,1002,1003` | Customer numbers the business recognises |
| `ROSSBY_CUSTODIANS` | none | Accounts to treat as exchanges, separated by commas |
| `ROSSBY_ORIGIN` | none | Extra site addresses allowed to call the demo and operator routes |
| `ROSSBY_POLL_MS` | `5000` | How often the watcher looks for new payments |
| `NEXT_PUBLIC_SITE_URL` | `http://127.0.0.1:4320` | Public address used for canonical and share links |

Demo keys are written to `.demo/keys.json`, which git ignores. Use them only on testnet.

The waiting period and expiry are fixed when the contract is deployed. The demo uses 120 and 600 seconds. The intended settings are 24 hours and 30 days.

## Layout

```text
contracts/    the collector contract, its tests and compiled code
deployments/  addresses and transactions of each deployment
scripts/      setup, demo, proof and storage renewal
web/app/      pages and API routes
web/lib/      matching, contract calls and database
web/worker/   the watcher
```

## Storage renewal

Stellar contract data has a lifetime that has to be extended. On testnet the minimum is 120,960 ledgers, about seven days. The contract does not extend its own data, so run this before it lapses:

```bash
npm run renew -- --dry-run
npm run renew
```

The first command shows the cost without sending anything. The second extends every record to 40 days and restores any that have lapsed. Use `--days` for a different length.

## Limits

Rossby is a testnet project. USDC here is a test dollar issued by the setup script and has no value. The contract has not been audited.

## License

[MIT](LICENSE)
