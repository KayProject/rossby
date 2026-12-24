import { encodeMuxedAccount, encodeMuxedAccountToAddress, encodeMuxedContractAddress } from '@stellar/stellar-sdk'
import type { ChainInvoice } from './chain.ts'
import { openDb, type Db, type DepositRow, type InvoiceRow } from './db.ts'
import { ACTION_FN, Engine } from './engine.ts'
import { customerIds, custodianAccounts, dbPath, deployment, type Deployment } from './env.ts'
import { ApiError } from './errors.ts'
import { isShared } from './guard.ts'
import { toUnits } from './money.ts'
import { cancelKey, invoiceNumber, isCancelKey, makeProof, readProof } from './proof.ts'
import { StellarChain, isAccount, isContract, readPayment, readSubmission } from './stellar.ts'
import type { ActionRequest, Deposit, Invoice, Overview } from './types.ts'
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

export const overview = (wallet: string | null): Overview => {
  const { db, d } = context()
  return overviewView(db, d, isShared(), wallet)
}

export function deposits(view: 'unclaimed' | 'all', sender: string | null): Deposit[] {
  if (!sender && isShared()) return []
  const { db, d } = context()
  const where = [...(view === 'unclaimed' ? ["state IN ('parked','claimed','challenged')"] : []), ...(sender ? ['sender = ?'] : [])].join(' AND ') || '1'
  return db.all<DepositRow>(`SELECT * FROM deposits WHERE ${where} ORDER BY arrived_at DESC, parent IS NOT NULL LIMIT 500`, ...(sender ? [sender] : [])).map((r) => depositView(db, d, r))
}

export function depositsBy(id: string): Deposit[] {
  const { db, d } = context()
  const rows = db.all<DepositRow>('SELECT * FROM deposits WHERE id = ? OR original_tx = ? ORDER BY parent IS NOT NULL', id, id)
  if (!rows.length) throw new ApiError(404, 'No payment with this number or transaction has reached us.')
  return rows.map((r) => depositView(db, d, r))
}

// Failed creations leave holes in an account's row of numbers. More than this many in a row means the row has ended.
const HOLES = 20

/** The invoice rows an account made. Its numbers are worked out again, so this survives a cleared disk. */
function madeBy(wallet: string): InvoiceRow[] {
  const { db, chain } = context()
  const out: InvoiceRow[] = []
  for (let n = 0, holes = 0; holes < HOLES; n++) {
    const row = db.invoice(invoiceNumber(chain.key('operator'), wallet, n))
    if (row) out.push(row)
    holes = row ? 0 : holes + 1
  }
  return out
}

export function invoices(wallet: string | null): Invoice[] {
  const { db, d } = context()
  if (wallet) return madeBy(wallet).filter((i) => i.confirmed).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 500).map((i) => invoiceView(db, d, i))
  if (isShared()) return []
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

/** `wallet` is the account that will see this invoice in its list. */
export async function createInvoice(code: string, amount: string, note: string, wallet: string | null): Promise<Invoice> {
  const { db, d, chain, engine } = context()
  const token = d.tokens.find((t) => t.code === code)
  if (!token) throw new ApiError(400, `The token must be one of: ${d.tokens.map((t) => t.code).join(', ')}.`)
  if (wallet === null && isShared()) throw new ApiError(400, 'Connect your wallet to create an invoice.')
  if (wallet !== null && !isAccount(wallet)) throw new ApiError(400, 'The wallet must be a G address.')
  let id: string
  let n = 0
  do id = invoiceNumber(chain.key('operator'), wallet ?? '', n++)
  while (db.invoice(id))
  // The note is saved first, so it is still there if the reply is lost and the watcher finds the invoice.
  db.run('INSERT INTO invoices (id, note, token, amount, created_at) VALUES (?, ?, ?, ?, ?)', id, note, token.contract, String(toUnits(amount)), new Date().toISOString())
  const sent = await chain.call('operator', 'create_invoice', [BigInt(id), token.contract, toUnits(amount)])
  engine.applyInvoice(id, { value: sent.value as ChainInvoice, ledger: sent.ledger })
  return { ...invoice(id), ...(isShared() ? { cancelKey: cancelKey(chain.key('operator'), id) } : {}) }
}

/** `key` is what the invoice's creator was given, needed on a shared site. */
export async function cancelInvoice(id: string, key?: string): Promise<Invoice> {
  const { chain, engine } = context()
  confirmedInvoice(id)
  if (isShared() && !(key && isCancelKey(chain.key('operator'), id, key))) throw new ApiError(403, 'Only the browser that created this invoice can cancel it.')
  const sent = await chain.call('operator', 'cancel_invoice', [BigInt(id)])
  engine.applyInvoice(id, { value: sent.value as ChainInvoice, ledger: sent.ledger })
  return invoice(id)
}

function known(id: string | undefined): DepositRow {
  const row = id && context().db.deposit(id)
  if (!row) throw new ApiError(404, 'No payment with this number has reached us.')
  return row
}

// The sender's own address with a memo added.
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

// What this server's own keys do for someone who asks. Everything else is signed with a wallet.
const OPERATOR = { approve: 'admin', challenge: 'admin', settle: 'operator', expire: 'operator' } as const
const isOperator = (action: ActionRequest['action']): action is keyof typeof OPERATOR => Object.hasOwn(OPERATOR, action)

/** Sending a refund that is due needs nobody's permission on the network either. Approving and holding do. */
export function checkOperator({ action }: ActionRequest): void {
  if (!isOperator(action)) throw new ApiError(403, 'This step has to be signed with a wallet.')
  if (isShared() && (action === 'approve' || action === 'challenge')) throw new ApiError(403, 'Connect the wallet that sent this payment, then sign to approve or hold it.')
}

export async function act(r: ActionRequest): Promise<{ hash: string; deposit: Deposit }> {
  const { db, d, chain, engine } = context()
  if (!isOperator(r.action)) throw new ApiError(403, 'This step has to be signed with a wallet.')
  const { fn } = ACTION_FN[r.action]
  const { id } = known(r.deposit)
  const sent = await chain.call(OPERATOR[r.action], fn, [id])
  return { hash: sent.hash, deposit: depositView(db, d, engine.noteCall(id, fn, sent)) }
}

// Prepares one action for a wallet to sign.
export async function build(r: ActionRequest, account: string): Promise<{ xdr: string }> {
  const { chain } = context()
  if (!isAccount(account)) throw new ApiError(400, 'The account must be a G address.')
  if (r.action === 'approve' || r.action === 'challenge') {
    const row = known(r.deposit)
    if (row.sender !== account) throw new ApiError(403, 'Only the wallet that sent this payment can approve or hold it here.')
    return { xdr: makeProof(chain.key('operator'), { account, action: r.action, deposit: row.id }) }
  }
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

// Prepares a payment to the business. Any number goes into the address, so no memo is needed.
export async function buildPayment(account: string, code: string, amount: string, number: string | null): Promise<{ xdr: string }> {
  const { d, chain } = context()
  if (!isAccount(account)) throw new ApiError(400, 'The account must be a G address.')
  const token = d.tokens.find((t) => t.code === code)
  if (!token) throw new ApiError(400, `The token must be one of: ${d.tokens.map((t) => t.code).join(', ')}.`)
  return { xdr: await chain.buildPayment(account, number ? withNumber(d.intake, number) : d.intake, token, amount) }
}

export async function submit(xdr: string): Promise<{ hash: string }> {
  const { db, d, chain, engine } = context()
  const payment = readPayment(xdr, d.intake, d.tokens)
  if (payment) return { hash: (await chain.submit(payment)).hash }
  const proof = readProof(xdr, chain.key('operator'))
  if (proof) {
    if (known(proof.deposit).sender !== proof.account) throw new ApiError(403, 'Only the wallet that sent this payment can approve or hold it here.')
    const { hash } = await act(proof)
    return { hash }
  }
  const s = readSubmission(xdr, d.collector, PUBLIC_FNS)
  if (!s) throw new ApiError(400, 'Only a payment to Rossby or one signed step on its contract can be sent here.')
  const sent = await chain.submit(s.tx)
  if (s.fn === 'register_custodian') db.addCustodian(String(s.args[0]), String(s.args[1]))
  else {
    const row = db.deposit(String(s.args[0]))
    if (row) engine.noteCall(row.id, s.fn, sent)
  }
  return { hash: sent.hash }
}
