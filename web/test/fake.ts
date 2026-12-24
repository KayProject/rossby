// An in-memory network with the collector's rules, for tests. One call or payment per ledger, 5 seconds each.
import { createHash } from 'node:crypto'
import { Keypair, StrKey } from '@stellar/stellar-sdk'
import { STATE, type Chain, type ChainEvent, type ChainInvoice, type EventPage, type Receipt, type Role, type Sent, type Unclaimed } from '../lib/chain.ts'
import { Db } from '../lib/db.ts'
import { Engine } from '../lib/engine.ts'
import { CONTRACT_ERRORS, ChainError, ContractError } from '../lib/errors.ts'
import { excessId } from '../lib/match.ts'

const sha = (s: string) => createHash('sha256').update(s).digest()
export const G = (name: string) => Keypair.fromRawEd25519Seed(sha(name)).publicKey()
export const C = (name: string) => StrKey.encodeContract(sha(name))
export const addresses = { collector: C('collector'), intake: G('intake'), payer: G('payer'), exchange: G('exchange'), xlm: C('xlm'), usdc: C('usdc') }
export const config = {
  collector: addresses.collector, intake: addresses.intake, startLedger: 100,
  tokens: [{ code: 'XLM', contract: addresses.xlm }, { code: 'USDC', contract: addresses.usdc }],
}
export const unit = (n: number) => BigInt(Math.round(n * 1e7))
const LIMIT = unit(500)
const refuse = (name: string): never => {
  throw new ContractError(Number(Object.entries(CONTRACT_ERRORS).find(([, v]) => v[0] === name)![0]))
}

export class FakeChain implements Chain {
  ledger = 100
  time = 1_800_000_000
  window = 120
  expiry = 600
  log: ChainEvent[] = []
  receipts = new Map<string, Receipt>()
  parked = new Map<string, Unclaimed>()
  invoices = new Map<string, ChainInvoice>()
  balances = new Map<string, bigint>()
  books = new Map<string, { receipted: bigint; swept: bigint; parked: bigint; refunded: bigint; credited: bigint }>()
  isPaused = false
  /** Function names of calls that landed. */
  landed: string[] = []
  tried: string[] = []
  pageSize = 100
  repeatEvents = false
  oldest = 0
  /** Runs before a call; may throw, or change the contract first. */
  before: ((fn: string, args: unknown[]) => void) | undefined
  /** Runs after a call has landed; may throw or never settle. */
  after: ((fn: string) => void | Promise<void>) | undefined

  next(seconds = 5) {
    this.ledger++
    this.time += seconds
  }
  wait(seconds: number) {
    this.ledger += Math.ceil(seconds / 5)
    this.time += seconds
  }
  get at() {
    return new Date(this.time * 1000).toISOString()
  }
  private index = 0
  private base(tx: string) {
    return { id: `${String(BigInt(this.ledger) << 32n).padStart(19, '0')}-${String(this.index++).padStart(10, '0')}`, ledger: this.ledger, at: this.at, tx }
  }
  private emit(tx: string, name: string, topics: unknown[], data: Record<string, unknown>) {
    this.log.push({ ...this.base(tx), kind: 'collector', name, topics, data })
  }
  private move(tx: string, token: string, from: string, to: string, amount: bigint, muxedId: unknown = null) {
    const add = (who: string, n: bigint) => this.balances.set(`${who} ${token}`, (this.balances.get(`${who} ${token}`) ?? 0n) + n)
    add(from, -amount)
    add(to, amount)
    this.log.push({ ...this.base(tx), kind: 'transfer', token, from, to, amount, muxedId })
  }
  balance = (who: string, token: string) => this.balances.get(`${who} ${token}`) ?? 0n
  private book(token: string) {
    let b = this.books.get(token)
    if (!b) this.books.set(token, (b = { receipted: 0n, swept: 0n, parked: 0n, refunded: 0n, credited: 0n }))
    return b
  }
  private txs = 0
  hash = () => sha(`tx ${this.txs++}`).toString('hex')

  pay(o: { id?: unknown; amount?: number; token?: string; from?: string; to?: string } = {}): string {
    this.next()
    const tx = this.hash()
    this.move(tx, o.token ?? addresses.usdc, o.from ?? addresses.payer, o.to ?? addresses.collector, unit(o.amount ?? 10), o.id ?? null)
    return tx
  }

  async events(after: { cursor: string } | { start: number }, upTo: number): Promise<EventPage> {
    let missed: EventPage['missed'] = null
    const from = 'cursor' in after ? after.cursor : `${String(BigInt(after.start) << 32n).padStart(19, '0')}`
    const fromLedger = Number(BigInt(from.split('-')[0]) >> 32n)
    if (fromLedger < this.oldest) missed = { from: fromLedger, to: this.oldest - 1 }
    const rest = this.log.filter((e) => e.ledger <= upTo && e.ledger >= this.oldest && (e.id > from || (this.repeatEvents && e.ledger >= 0)))
    const events = this.repeatEvents ? rest : rest.slice(0, this.pageSize)
    const more = events.length < rest.length
    return {
      events, missed,
      cursor: more ? events.at(-1)!.id : `${((BigInt(upTo) << 32n) + 0xffffffffn).toString().padStart(19, '0')}-4294967295`,
      through: more ? events.at(-1)!.ledger - 1 : upTo,
    }
  }
  async position(token: string) {
    const b = this.book(token)
    const held = b.receipted - b.swept + b.parked - b.refunded - b.credited
    const balance = this.balance(addresses.collector, token)
    return { value: { balance, held, unmatched: balance - held, ...b }, ledger: this.ledger }
  }
  async deposit(id: string) {
    return { value: structuredClone({ receipt: this.receipts.get(id) ?? null, unclaimed: this.parked.get(id) ?? null }), ledger: this.ledger }
  }
  async invoice(id: string) {
    return { value: structuredClone(this.invoices.get(id) ?? null), ledger: this.ledger }
  }
  async custodian(_account: string): Promise<string | null> {
    return null
  }
  async paused() {
    return this.isPaused
  }

  async call(_role: Role, fn: string, args: unknown[]): Promise<Sent> {
    this.tried.push(fn)
    this.before?.(fn, args)
    const sent = this.act(fn, args)
    await this.after?.(fn)
    return sent
  }

  // Runs one collector call, as anyone on the network could.
  act(fn: string, args: unknown[]): Sent {
    this.next()
    const tx = this.hash()
    const value = structuredClone(this.run(tx, fn, args as any[]))
    this.landed.push(fn)
    return { hash: tx, at: this.at, ledger: this.ledger, value }
  }

  private pending(id: string): Unclaimed {
    const u = this.parked.get(id) ?? refuse('UnclaimedNotFound')
    if (u.state === STATE.refunded) refuse('AlreadyRefunded')
    if (u.state === STATE.credited) refuse('AlreadyCredited')
    return u
  }

  private run(tx: string, fn: string, a: any[]): unknown {
    if (this.isPaused && !['challenge', 'approve'].includes(fn)) refuse('Paused')
    const { collector, intake } = addresses
    const now = BigInt(this.time)
    const id = a[0] as string
    const unused = (x: string) => {
      if (this.receipts.has(x)) refuse('AlreadyReceipted')
      if (this.parked.has(x)) refuse('AlreadyParked')
    }
    const backed = (token: string, amount: bigint) => {
      const b = this.book(token)
      if (amount > this.balance(collector, token) - (b.receipted - b.swept + b.parked - b.refunded - b.credited)) refuse('NotBacked')
    }
    const park = (x: string, token: string, amount: bigint, sender: string, original: string, reason: number, named: bigint | null, needs_id: boolean) => {
      const u: Unclaimed = {
        token, amount, sender, reason, named, needs_id, needs_approval: amount >= LIMIT, approved: false, state: STATE.parked,
        parked_at: now, expires_at: now + BigInt(this.expiry), ready_at: null, refund_to: null, refunded_at: null, credit_to: null,
      }
      this.parked.set(x, u)
      this.book(token).parked += amount
      this.emit(tx, 'parked', [x], { token, amount, sender, tx: original, reason, named, needs_id, expires_at: u.expires_at })
      return u
    }
    const receipt = (x: string, customer: bigint, token: string, amount: bigint, sender: string, original: string, needsId: boolean) => {
      backed(token, amount)
      let taken = amount
      const inv = this.invoices.get(String(customer))
      if (customer >= 1_000_000_000n) {
        const i = inv ?? refuse('InvoiceNotFound')
        if (i.cancelled || i.paid === i.amount) refuse('InvoiceClosed')
        if (i.token !== token) refuse('WrongToken')
        taken = amount < i.amount - i.paid ? amount : i.amount - i.paid
        i.paid += taken
        i.excess += amount - taken
        this.emit(tx, 'invoice_changed', [customer], { paid: i.paid, excess: i.excess, cancelled: false })
      }
      const r: Receipt = { customer, token, amount: taken, sender, received_at: now, swept_at: null }
      this.receipts.set(x, r)
      this.book(token).receipted += taken
      this.emit(tx, 'receipted', [customer, x], { token, amount: taken, sender, tx: original })
      if (amount > taken) park(excessId(x), token, amount - taken, sender, original, 5, customer, needsId)
      return r
    }
    switch (fn) {
      case 'receipt':
      case 'collect': {
        const [, customer, token, amount, sender, original, needsId] = a
        unused(id)
        if (fn === 'collect') this.move(tx, token, intake, collector, amount)
        return receipt(id, customer, token, amount, sender, original, needsId)
      }
      case 'park':
      case 'collect_unclaimed': {
        const [, token, amount, sender, original, reason, named, needsId] = a
        unused(id)
        if (fn === 'collect_unclaimed') this.move(tx, token, intake, collector, amount)
        backed(token, amount)
        const i = this.invoices.get(String(named))
        if (i && i.paid === i.amount && i.token === token) i.excess += amount
        return park(id, token, amount, sender, original, reason, named, needsId)
      }
      case 'sweep': {
        const r = this.receipts.get(id) ?? refuse('ReceiptNotFound')
        if (r.swept_at !== null) refuse('AlreadySwept')
        r.swept_at = now
        this.book(r.token).swept += r.amount
        this.move(tx, r.token, collector, 'treasury', r.amount)
        this.emit(tx, 'swept', [r.customer, id], { token: r.token, amount: r.amount })
        return r
      }
      case 'claim':
      case 'vouch': {
        const u = this.pending(id)
        if (u.state !== STATE.parked) refuse('NotParked')
        if (fn === 'claim' && u.needs_id) refuse('NeedsCustomerId')
        Object.assign(u, { state: STATE.claimed, ready_at: now + BigInt(this.window), refund_to: a[1] ?? null, credit_to: null })
        this.emit(tx, 'claimed', [id], { refund_to: u.refund_to, ready_at: u.ready_at })
        return u
      }
      case 'challenge': {
        const u = this.pending(id)
        if (u.state !== STATE.claimed) refuse('NotClaimed')
        if (now >= u.ready_at!) refuse('WindowClosed')
        Object.assign(u, { state: STATE.challenged, approved: false })
        this.emit(tx, 'challenged', [id], {})
        return u
      }
      case 'approve': {
        const u = this.pending(id)
        u.approved = true
        this.emit(tx, 'approved', [id], {})
        return u
      }
      case 'settle':
      case 'expire': {
        const u = this.pending(id)
        if (fn === 'settle') {
          if (u.state === STATE.parked) refuse('NotClaimed')
          if (!u.approved && (u.state === STATE.challenged || u.needs_approval)) refuse('NeedsApproval')
          if (!u.approved && now < u.ready_at!) refuse('TooEarly')
        } else {
          if (now < u.expires_at || (u.ready_at !== null && now < u.ready_at)) refuse('TooEarly')
          if (u.needs_id && !u.refund_to && !u.approved) refuse('NeedsApproval')
        }
        Object.assign(u, { state: STATE.refunded, refunded_at: now })
        this.book(u.token).refunded += u.amount
        this.move(tx, u.token, collector, u.sender, u.amount)
        this.emit(tx, 'refunded', [id], { to: u.sender, refund_to: u.refund_to, token: u.token, amount: u.amount })
        return u
      }
      case 'request_credit': {
        const u = this.pending(id)
        if (u.state !== STATE.parked) refuse('NotParked')
        if (now >= u.expires_at) refuse('Expired')
        u.credit_to = a[1]
        this.emit(tx, 'credit_requested', [id], { customer: a[1] })
        return u
      }
      case 'accept_credit': {
        const u = this.pending(id)
        if (u.state !== STATE.parked) refuse('NotParked')
        if (now >= u.expires_at) refuse('Expired')
        if (u.credit_to === null) refuse('NoCreditRequest')
        if (u.credit_to !== a[1]) refuse('CreditMismatch')
        const inv = this.invoices.get(String(a[1]))
        if (a[1] >= 1_000_000_000n && (!inv || inv.cancelled || inv.paid === inv.amount)) refuse(inv ? 'InvoiceClosed' : 'InvoiceNotFound')
        u.state = STATE.credited
        this.book(u.token).credited += u.amount
        this.emit(tx, 'credited', [id], { customer: a[1], amount: u.amount })
        return receipt(id, a[1], u.token, u.amount, u.sender, 'ab'.repeat(32), u.needs_id)
      }
      case 'create_invoice': {
        if (this.invoices.has(String(a[0]))) refuse('InvoiceExists')
        const i: ChainInvoice = { token: a[1], amount: a[2], paid: 0n, excess: 0n, cancelled: false, created_at: now }
        this.invoices.set(String(a[0]), i)
        this.emit(tx, 'invoice_created', [a[0]], { token: a[1], amount: a[2] })
        return i
      }
      case 'cancel_invoice': {
        const i = this.invoices.get(String(a[0])) ?? refuse('InvoiceNotFound')
        if (i.paid > 0n) refuse('InvoiceHasPayments')
        i.cancelled = true
        this.emit(tx, 'invoice_changed', [a[0]], { paid: 0n, excess: 0n, cancelled: true })
        return i
      }
      case 'register_custodian':
        this.emit(tx, 'custodian_registered', [a[0]], { voucher: a[1] })
        return null
    }
    throw new ChainError(`unknown call ${fn}`)
  }
}

export function setup(db = new Db(':memory:')) {
  const chain = new FakeChain()
  db.addCustomers(['1001', '1002'])
  db.addCustodian(addresses.exchange, null)
  // Work steps run together, so only one call at a time may touch the fake books: it is synchronous.
  const engine = new Engine(db, chain, config, () => chain.time * 1000)
  const settleDown = async (max = 12) => {
    for (let i = 0; i < max; i++) if (!(await engine.tick()).busy) return
    throw new Error('the engine did not settle')
  }
  const only = () => db.all<any>('SELECT * FROM deposits ORDER BY arrived_ledger, parent IS NOT NULL')
  return { db, chain, engine, settleDown, rows: only }
}
