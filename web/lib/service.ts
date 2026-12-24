import { randomInt } from 'node:crypto'
import { encodeMuxedAccount, encodeMuxedAccountToAddress, encodeMuxedContractAddress } from '@stellar/stellar-sdk'
import type { ChainInvoice, Role } from './chain.ts'
import { openDb, type Db, type DepositRow, type InvoiceRow } from './db.ts'
import { ACTION_FN, Engine } from './engine.ts'
import { customerIds, custodianAccounts, dbPath, deployment, isDemo, type Deployment } from './env.ts'
import { ApiError } from './errors.ts'
import { isShared, mayUse, own } from './guard.ts'
import { fromUnits, toUnits } from './money.ts'
import { StellarChain, isAccount, isContract, readSubmission } from './stellar.ts'
import type { ActionRequest, Deposit, Invoice, Overview, PayKind } from './types.ts'
import { depositView, invoiceView, overviewView } from './views.ts'

export type Context = { d: Deployment; db: Db; chain: StellarChain; engine: Engine }
let current: Context | undefined
let fixed: Context | undefined

// Tests supply their own network and database.
export const useContext = (c: Context | undefined) => (fixed = c)

// Opened on first use, and again when the deployment file changes.
export function context(): Context {
  if (fixed) return fixed
  const d = deployment()
  if (current?.d === d) return current
  const db = openDb(dbPath(), d.collector)
  db.addCustomers(customerIds())
  for (const a of [...custodianAccounts(), ...(d.custodian ? [d.custodian] : [])]) db.addCustodian(a, null)
  const chain = new StellarChain(d, db)
  current = { d, db, chain, engine: new Engine(db, chain, d) }
  return current
}

export const overview = (): Overview => {
  const { db, d } = context()
  return { ...overviewView(db, d, isDemo()), ...(isShared() ? { shared: true as const } : {}) }
}

export function depositsFrom(sender: string): Deposit[] {
  const { db, d } = context()
  return db.all<DepositRow>("SELECT * FROM deposits WHERE sender = ? AND state IN ('parked','claimed','challenged') ORDER BY arrived_at DESC, id LIMIT 50", sender).map((r) => depositView(db, d, r))
}

export function deposits(view: 'unclaimed' | 'all'): Deposit[] {
  const { db, d } = context()
  const where = view === 'unclaimed' ? "WHERE state IN ('parked','claimed','challenged')" : ''
  return db.all<DepositRow>(`SELECT * FROM deposits ${where} ORDER BY arrived_at DESC, parent IS NOT NULL LIMIT 500`).map((r) => depositView(db, d, r))
}

export function depositsBy(id: string): Deposit[] {
  const { db, d } = context()
  const rows = db.all<DepositRow>('SELECT * FROM deposits WHERE id = ? OR original_tx = ? ORDER BY parent IS NOT NULL', id, id)
  if (!rows.length) throw new ApiError(404, 'No payment with this number or transaction has reached us.')
  return rows.map((r) => depositView(db, d, r))
}

export function invoices(): Invoice[] {
  const { db, d } = context()
  return db.all<InvoiceRow>('SELECT * FROM invoices WHERE confirmed = 1 ORDER BY created_at DESC LIMIT 500').map((i) => invoiceView(db, d, i))
}

function confirmedInvoice(id: string): InvoiceRow {
  const row = context().db.invoice(id)
  if (!row?.confirmed) throw new ApiError(404, 'There is no invoice with this number.')
  return row
}

export function invoice(id: string): Invoice {
  const { db, d } = context()
  return invoiceView(db, d, confirmedInvoice(id))
}

export async function createInvoice(code: string, amount: string, note: string): Promise<Invoice> {
  const { db, d, chain, engine } = context()
  const token = d.tokens.find((t) => t.code === code)
  if (!token) throw new ApiError(400, `The token must be one of: ${d.tokens.map((t) => t.code).join(', ')}.`)
  let id: string
  do id = String(randomInt(1_000_000_000, 10_000_000_000))
  while (db.invoice(id))
  // The note is saved first, so it is still there if the reply is lost and the watcher finds the invoice.
  db.run('INSERT INTO invoices (id, note, token, amount, created_at) VALUES (?, ?, ?, ?, ?)', id, note, token.contract, String(toUnits(amount)), new Date().toISOString())
  const sent = await chain.call('operator', 'create_invoice', [BigInt(id), token.contract, toUnits(amount)])
  engine.applyInvoice(id, { value: sent.value as ChainInvoice, ledger: sent.ledger })
  return invoice(id)
}

export async function cancelInvoice(id: string): Promise<Invoice> {
  const { chain, engine } = context()
  confirmedInvoice(id)
  const sent = await chain.call('operator', 'cancel_invoice', [BigInt(id)])
  engine.applyInvoice(id, { value: sent.value as ChainInvoice, ledger: sent.ledger })
  return invoice(id)
}

function known(id: string | undefined): DepositRow {
  const row = id && context().db.deposit(id)
  if (!row) throw new ApiError(404, 'No payment with this number has reached us.')
  return row
}

// The sender's own address with a customer number added.
export const withNumber = (address: string, id: string) =>
  isContract(address) ? encodeMuxedContractAddress(address, id) : encodeMuxedAccountToAddress(encodeMuxedAccount(address, id))

function callArgs(r: ActionRequest, account: string, voucher: string | undefined): unknown[] {
  if (r.action === 'register_custodian') {
    if (!voucher || !(isAccount(voucher) || isContract(voucher))) throw new ApiError(400, 'The voucher key must be a G or C address.')
    return [account, voucher]
  }
  const row = known(r.deposit)
  if (r.action === 'credit') return [row.id, BigInt(r.customerId!)]
  if (r.action === 'vouch') return [row.id, withNumber(row.sender, r.customerId!)]
  return [row.id]
}

// What one visitor sees: on a shared site, payments and invoices started elsewhere are marked.
export const seenBy = (req: Request, d: Deposit): Deposit => (mayUse(d.originalTx, req, true) ? d : { ...d, locked: true })
export const invoiceSeenBy = (req: Request, i: Invoice): Invoice =>
  ({ ...i, deposits: i.deposits.map((d) => seenBy(req, d)), ...(mayUse(i.id, req, false) ? {} : { locked: true as const }) })

/** On a shared site, stops a visitor from using the demo keys on something another visitor started. */
export function checkOwn(r: ActionRequest, req: Request): void {
  if (!isShared()) return
  if (r.action === 'register_custodian') {
    if (r.voucher && r.voucher !== context().d.voucher) throw new ApiError(403, 'The demo exchange keeps its own key here. Connect a wallet to register another.')
    return
  }
  // Sending a refund that is due needs nobody's permission on the network either.
  if (r.action === 'settle' || r.action === 'expire') return
  if (!mayUse(known(r.deposit).original_tx, req, r.action !== 'challenge')) {
    throw new ApiError(403, 'This payment was started in another browser. Send your own test payment to try this.')
  }
}

// Runs one action with the demo keys.
export async function act(r: ActionRequest): Promise<{ hash: string; deposit: Deposit | null }> {
  const { db, d, chain, engine } = context()
  let role: Role = 'operator'
  if (r.action === 'challenge' || r.action === 'approve') role = 'admin'
  else if (r.action === 'vouch') role = 'voucher'
  else if (r.action === 'register_custodian') role = 'custodian'
  else if (r.action === 'claim' || r.action === 'credit') {
    const { sender } = known(r.deposit)
    const own = (['payer', 'exchange', 'custodian'] as const).find((x) => d[x] === sender)
    if (!own) throw new ApiError(409, 'This payment came from an account outside the demo. Use the wallet that sent it.')
    role = own
  }
  const { fn } = ACTION_FN[r.action]
  const args = callArgs(r, d.custodian, r.voucher ?? d.voucher)
  const sent = await chain.call(role, fn, args)
  if (r.action === 'register_custodian') {
    db.addCustodian(String(args[0]), String(args[1]))
    return { hash: sent.hash, deposit: null }
  }
  return { hash: sent.hash, deposit: depositView(db, d, engine.noteCall(r.deposit!, fn, sent)) }
}

// Prepares one action for a wallet to sign.
export async function build(r: ActionRequest, account: string): Promise<{ xdr: string }> {
  const { chain } = context()
  if (!isAccount(account)) throw new ApiError(400, 'The account must be a G address.')
  const args = callArgs(r, account, r.voucher)
  if (r.action === 'claim' || r.action === 'credit') {
    if (known(r.deposit).sender !== account) throw new ApiError(403, 'Only the account that sent this payment can do this.')
  }
  if (r.action === 'vouch') {
    const voucher = await chain.custodian(known(r.deposit).sender)
    if (!voucher) throw new ApiError(409, 'The account that sent this payment has not registered a key for this.')
    if (voucher !== account) throw new ApiError(403, 'Only the key registered by the sending account can do this.')
  }
  return { xdr: await chain.build(account, ACTION_FN[r.action].fn, args) }
}

const PUBLIC_FNS = new Set(Object.values(ACTION_FN).map((a) => a.fn))

export async function submit(xdr: string, req?: Request): Promise<{ hash: string }> {
  const { db, d, chain, engine } = context()
  const s = readSubmission(xdr, d.collector, PUBLIC_FNS)
  if (!s) throw new ApiError(400, 'Only one signed step on our own contract can be sent here.')
  const sent = await chain.submit(s.tx)
  if (s.fn === 'register_custodian') db.addCustodian(String(s.args[0]), String(s.args[1]))
  else {
    const row = db.deposit(String(s.args[0]))
    if (row) {
      engine.noteCall(row.id, s.fn, sent)
      // Whoever signs for a payment may then try the operator's side of it.
      if (req) own(row.original_tx, req)
    }
  }
  return { hash: sent.hash }
}

const DEMO_AMOUNT = '5'
const DEMO_MAX = toUnits('2000')

// Makes a test payment from a demo account.
export async function pay(kind: PayKind, amount?: string, invoice?: string): Promise<{ hash: string }> {
  const { d, chain } = context()
  let token = d.tokens.find((t) => t.code === 'USDC') ?? d.tokens[0]
  let to = d.collector
  let units = toUnits(amount ?? DEMO_AMOUNT)
  if (kind === 'customer') to = encodeMuxedContractAddress(d.collector, customerIds()[0])
  if (kind === 'unknown_id') to = encodeMuxedContractAddress(d.collector, '404040')
  if (kind === 'invoice') {
    const i = confirmedInvoice(invoice!)
    token = d.tokens.find((t) => t.contract === i.token)!
    to = encodeMuxedContractAddress(d.collector, i.id)
    const due = BigInt(i.amount) - BigInt(i.paid)
    if (!amount && due > 0n) units = due
  }
  if (units > DEMO_MAX) throw new ApiError(400, `Demo payments go up to ${fromUnits(DEMO_MAX)}.`)
  const { hash } = await chain.pay(kind === 'from_exchange' ? 'custodian' : d.payer ? 'payer' : 'exchange', token.contract, to, units)
  return { hash }
}

