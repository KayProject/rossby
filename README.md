# Rossby

Rossby handles payments that reach a Stellar business address without saying who they are from. Payments it can match are credited to a customer or an invoice. The rest are set aside in a contract, each with a public record, until the sender takes the money back or puts it toward their own account.

It runs on Stellar testnet with test money.

## The problem

Exchanges, wallets and payment companies often give every customer the same Stellar address and tell payments apart by a memo on each one. People forget the memo, mistype it, or pay an invoice that is already closed. The money still arrives, and someone has to work out whose it is, check that the person asking for it really sent it, and return it by hand.

Refunds to exchanges are harder. An exchange sends from one account shared by all its customers, so a refund to that account without a memo creates the same problem on the other side.

## How it works

```mermaid
flowchart TD
  P[Payment arrives] --> W{Does its memo or invoice number match?}
  W -- yes --> R[Receipt on the contract] --> T[Moved to the treasury]
  W -- no --> K[Parked with a public record]
  K -- sender signs a claim --> D[Waiting period]
  K -- exchange confirms its customer --> D
  D --> B[Back to the sender]
  K -- sender asks for credit --> C[Operator accepts the same memo or invoice number]
  C --> R
  K -- time runs out --> B
```

A watcher reads token transfers to the contract and to the intake account from Stellar RPC. It takes the memo or invoice number from the payment, then records a receipt or parks the money. Either one is a number, sent as an ordinary memo or built into the address: a `W` address is a contract address with the number inside, and an `M` address is an account address with the number inside.

**Send it back.** The account that sent the payment signs a claim. After a waiting period, anyone can trigger the refund, and it can only go to that account.

**Use it for my account or invoice.** The same account signs a request naming its memo or invoice number. The operator accepts exactly what was signed, and the payment becomes a normal receipt.

**Invoices.** Each invoice has its own `W` address. A payment settles what is due, and anything extra is parked for the sender under its own id.

**Exchanges.** An exchange registers a key that can confirm its customers. That key names the customer, and the refund goes back to the exchange's account with the customer's memo built into the address.

## Safety rules

The contract enforces these:

- Unmatched money goes back to its recorded sender, or to the receiver when that sender signs for it. No other destination exists.
- Only the recorded sender can ask for credit. The operator can accept only the memo or invoice number the sender signed.
- An exchange's confirmation key can add a customer's memo to a refund address. It cannot change the account the refund goes to.
- A deposit id is used once, so a payment cannot be receipted twice or refunded twice.
- Recorded amounts can never add up to more than the contract holds.
- A claimed refund at or above a token's limit needs the admin's approval. After the expiry date it can go back to the sender without it.
- The admin can challenge a claim during the waiting period. A challenge delays a refund and cannot redirect it.
- Parked money that nobody claims can be returned to its sender by anyone once it expires. If the sender is a known exchange and no memo was given, the admin has to approve that return.
- Pausing stops payments, claims, refunds and sweeps. Challenges and approvals still work.

## What is trusted

A Stellar contract cannot see the payments sent to it, so the operator reports each one: the sender, the amount, the original transaction and any memo or invoice number. A dishonest operator could report the wrong sender.

That report can be checked by anyone. Every record names the original transaction, and the public payment page reads that transaction from Horizon in the visitor's browser and compares the sender, amount and token with the record. A difference is shown on the page.

The operator also decides which accounts are treated as exchanges, and the admin holds the approval, challenge and pause powers listed above.

## Run it

You need Node 24 or later. The contract is already compiled in `contracts/wasm`, so Rust is only needed to change or test it.

```bash
git clone https://github.com/KayProject/rossby
cd rossby
npm install
npm run local
```

The first run creates testnet accounts, a test dollar and a contract, which takes about a minute. Later runs reuse them. When the terminal says Rossby is running, open http://127.0.0.1:4320. Press Ctrl+C to stop, and use `npm run local -- --fresh` to start again with a new contract. If port 4320 is taken, choose another with `npm run local -- --port 4350`.

### Five-minute walkthrough

You need the [Varial](https://varialwallet.com) browser extension, set to Testnet.

1. Open http://127.0.0.1:4320/operator. Under Make a payment, connect Varial and choose Get free test XLM if the account is empty. Pay 10 XLM and leave Memo empty.
2. Open the payment when it appears in the unclaimed list. Its timeline links to the original transaction, and the page compares the record with that transaction on Stellar.
3. Choose Open the sender's page, then Send it back, and sign. On testnet the waiting period is two minutes.
4. While that runs, create an invoice in XLM at `/invoices` and make another payment with no memo, for the invoice's amount. Find it at `/claim`, choose Use it for my account or invoice and enter the invoice number. The invoice changes to paid.
5. Return to the first payment. When its waiting period ends the watcher sends the refund by itself, and the timeline links to the refund transaction.

To try an exchange refund, register a confirming key at `/custodian` with the account you will pay from, then make a payment without a memo and confirm its customer on the same page. Other unclaimed payments go back to their sender by themselves after ten minutes. Exchange payments wait for the customer's memo or an approval.

### Use a phone wallet

The Varial phone app can connect too, when the site is served over https, because the app does not sign for plain http pages. Create a free project at [dashboard.walletconnect.com](https://dashboard.walletconnect.com), set `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` to its id, and add the https address to `ROSSBY_ORIGIN`. A computer then shows a code to scan with the app, and a phone shows a button that opens it.

## Tests

```bash
npm run contract:test
npm run scripts:test
npm run typecheck -w web
npm test -w web
```

To rebuild the contract, install the [Stellar CLI](https://developers.stellar.org/docs/tools/cli) and the Rust target `wasm32v1-none`, then run `npm run contract:build`. The result is written to `contracts/wasm`.

## Proof on testnet

`npm run verify -- --name testnet` checks the recorded transactions, contract records and refusals below against the public ledger. It needs no keys and sends nothing. Without `--name`, it checks the contract your own copy created.

<!-- proof:start -->
Contract: [`CAQCD6HVMOZVWO32VA6UALV4DGBMUXUQU7YWLDKJQFJCCKEH6KOHVQA2`](https://stellar.expert/explorer/testnet/contract/CAQCD6HVMOZVWO32VA6UALV4DGBMUXUQU7YWLDKJQFJCCKEH6KOHVQA2)

| What happened | Transactions, in order |
|---|---|
| Matched payment moved to the treasury | [`12f1ae3d`](https://stellar.expert/explorer/testnet/tx/12f1ae3db0146f88a8117b0744842fc0622184bae3781fda89ac730629d9ec54) [`fa538516`](https://stellar.expert/explorer/testnet/tx/fa538516d9b8a0904371eb17f422b9cff0f4d9bded5bea75b8f6c8e7bdb72a30) [`d5fe4fed`](https://stellar.expert/explorer/testnet/tx/d5fe4fed152aec57218b4ff1cd4295c9b6b8922380a4b9c3893aaff96c589174) |
| Payment with no memo, claimed and refunded | [`592ec786`](https://stellar.expert/explorer/testnet/tx/592ec786f0595879c1594d67d98ec9a635e157302e6c8aa48b0b3a1522d4b317) [`4ad533ac`](https://stellar.expert/explorer/testnet/tx/4ad533acc3b837e1fb105b050561385666a51640c6d9c3ffdb8556461ca839ab) [`dcea259c`](https://stellar.expert/explorer/testnet/tx/dcea259ce3d577b0bdea1514d9bbb196e3b47f1ca2ef5b6f3f2e8326d0753f81) [`bc4a722f`](https://stellar.expert/explorer/testnet/tx/bc4a722fcbb212b6b99cd27e7b12b144edbfc8cac4b246dd2d3a2f5c6f4b7fc4) |
| Claim by another account, refused on the ledger | [`16e0133c`](https://stellar.expert/explorer/testnet/tx/16e0133c3a74c65f66926e3ef4dc5e3ab3c789cd79a029578e907bdc3296f462) |
| Exchange payment, refunded with memo 555001 in the address | [`98304cd5`](https://stellar.expert/explorer/testnet/tx/98304cd57a3c98610be8bdfb9b5dd178931e02e75d91937e66bcb68cf6e6d290) [`5b9894c7`](https://stellar.expert/explorer/testnet/tx/5b9894c7f385dec5da67215cfe8162a60bb5d3463762dd35447f078886adff15) [`3d81f715`](https://stellar.expert/explorer/testnet/tx/3d81f7151b9eae67f808a9b595823343861c9b921fd5a57b2e8847ba79121b99) [`ad337e82`](https://stellar.expert/explorer/testnet/tx/ad337e82f76099480d5e06ced325b71f16ffd3a5464f6ad80b6f6d3d97b4613c) |
| Refund held, then approved | [`4b3b8e30`](https://stellar.expert/explorer/testnet/tx/4b3b8e3071278819ba15fa70970c71ebcfe4259b87433f304a58bc749a77b874) [`ee67440b`](https://stellar.expert/explorer/testnet/tx/ee67440bf5495bfd04b16a3a2b989a3fe14baf09b29480b0620c723037e5a02c) [`c0a1a3ae`](https://stellar.expert/explorer/testnet/tx/c0a1a3ae434f372363bbffa39554e2fb13ab056fd227acc5e2d178c0beb4f706) [`a379cb8f`](https://stellar.expert/explorer/testnet/tx/a379cb8ff3d23333abfb7cb83462d1f0027e35372766f66b80fd2da49de2842a) |
| Payment credited to an invoice by its sender | [`074454fb`](https://stellar.expert/explorer/testnet/tx/074454fb8ec370b4dcb9d917b5f5288c995f87452d47338e55ce7648594a418b) [`ee41f993`](https://stellar.expert/explorer/testnet/tx/ee41f9935db413e1286b7f0fe2166c4cd56e318b240d0afef6e4ce46f0b681ff) [`323cefe5`](https://stellar.expert/explorer/testnet/tx/323cefe54c51493d26e23c33f04e8dcbefeb1be2f6f4fb11c8f2d2f1736cffd9) [`f4064948`](https://stellar.expert/explorer/testnet/tx/f4064948cf4fd1dfa1d6cad7e59438b20dba15cafccb6e4c248658275d6ee6e7) |
| Unclaimed payment returned at expiry | [`f2ff27c8`](https://stellar.expert/explorer/testnet/tx/f2ff27c808f80815d7caa0a6dde771702eef7f2a038feba0e86785bcf1bf4ee9) [`c3f2337c`](https://stellar.expert/explorer/testnet/tx/c3f2337c1ff3c8d958bbf779282892fe6ff62557e0d96a8123039f6d6dae0934) [`6b242ffe`](https://stellar.expert/explorer/testnet/tx/6b242ffee863649051755b940e38f0750d2ffb37db2c32a17abe5068b45debd2) |
| 13 USDC paid on a 10 USDC invoice, extra set aside | [`3c01d231`](https://stellar.expert/explorer/testnet/tx/3c01d2314316d09c2fffc3915e447d3a5d3ba51eabbe0f9e563488106cc7abe4) [`0391d5de`](https://stellar.expert/explorer/testnet/tx/0391d5de0cb0cdd2b4ad4858f7804798221ce24174b2c69bbc0a415c1b91d7ca) |

Every transaction, deposit and refusal is listed in [deployments/testnet.json](deployments/testnet.json). Check them all with `npm run verify -- --name testnet`.
<!-- proof:end -->

## Contract functions

| Function | Who signs | What it does |
|---|---|---|
| `receipt`, `collect` | operator, intake | Credit a payment to a customer or invoice. `collect` first moves the money in from the intake account |
| `park`, `collect_unclaimed` | operator, intake | Set aside a payment that could not be matched |
| `sweep` | operator | Move a credited payment to the treasury |
| `claim` | recorded sender | Ask for the money back |
| `request_credit` | recorded sender | Ask for the money to count toward a memo or invoice number |
| `accept_credit` | operator | Accept that request, for the same memo or invoice number |
| `register_custodian` | exchange account | Choose the key that confirms the exchange's customers |
| `vouch` | exchange's key | Confirm the customer and start a refund with their memo in the address |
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
| `ROSSBY_DB` | `.rossby/rossby.db` | SQLite file used by the watcher and the site |
| `ROSSBY_PRIVATE` | off | `1` lets everyone who can open the site see every payment and invoice, approve and hold any refund and cancel any invoice, with no hourly limits. `npm run local` sets it. The hosted service ignores it |
| `ROSSBY_CUSTOMERS` | `1001,1002,1003` | Customer memos the business recognises |
| `ROSSBY_CUSTODIANS` | none | Accounts to treat as exchanges, separated by commas |
| `ROSSBY_ORIGIN` | none | Extra site addresses allowed to send requests to the API |
| `ROSSBY_POLL_MS` | `5000` | How often the watcher looks for new payments |
| `ROSSBY_MAX_XLM` | `100` | Most test XLM one script run may spend. `--max-xlm` sets it for scripts that take the option |
| `STELLAR_RPC_URL` | Stellar's public testnet RPC | RPC service used by the scripts and written to new deployment files |
| `STELLAR_HORIZON_URL` | Stellar's public testnet Horizon | Horizon service used by the scripts and written to new deployment files |
| `ROSSBY_SERVICE_URL` | none | Address of the hosted service. With it set when the site is built, the site passes every API request to that service |
| `ROSSBY_SEED` | none | Hosted service only. At least 32 random characters, from which its testnet keys and its contract's address are made |
| `ROSSBY_SITE_ISSUER`, `ROSSBY_SITE_AUDIENCE`, `ROSSBY_SITE_PROJECT` | none | Hosted service only. The Vercel project whose signed requests it answers |
| `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` | none | WalletConnect project id, 32 letters and digits, that lets people connect Varial on a phone. The phone option is hidden without it, and on pages not served over https. Read when the site is built |
| `NEXT_PUBLIC_SITE_URL` | `http://127.0.0.1:4320` | Public address used for canonical and share links |

The setup's keys are written to `.rossby/keys.json`, which git ignores. Use them only on testnet.

The waiting period and expiry are fixed when the contract is deployed. The setup script uses 120 and 600 seconds, and the live site 120 and 3,600. The intended settings are 24 hours and 30 days.

## Hosting

The live site at [rossby.namite.xyz](https://rossby.namite.xyz) is two parts: the site on Vercel, and one service on Render that runs the watcher and the API (`web/worker/hosted.ts`, set up by `render.yaml`). Browsers only talk to the site, which passes API requests on, and the service refuses anyone else.

The service keeps nothing it cannot lose. A restart makes the same keys from its seed, finds the same contract and rebuilds its records from contract events. Records older than the network's event history come from the service's own transactions. The contract refunds each payment at most once, so two copies running at the same time cannot pay twice.

The live site lists nothing until a wallet connects, then only the payments that wallet sent and the invoices it made. The API filters the lists by the address it is given. An address is public, so this keeps lists apart and does not hide them, and a direct link to a payment or invoice opens for anyone. Paying, claiming, crediting and confirming a customer are all signed in the visitor's own wallet. A refund can be approved or held only by the wallet that sent the payment: it signs a transaction that carries sequence number 0, which Stellar can never run, and the service checks the signature before it acts. An invoice can be cancelled only from the browser that created it. Each visitor has an hourly limit.

## Layout

```text
contracts/    the collector contract, its tests and compiled code
deployments/  addresses and transactions of each deployment
scripts/      setup, local run, proof and storage renewal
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

Rossby is a testnet project. USDC here is a test dollar issued by the setup script and has no value.

## License

[MIT](LICENSE)

The phone connection uses WalletConnect's `@walletconnect/sign-client`, which has its own license. Portions © 2025 Reown, Inc. All Rights Reserved.
