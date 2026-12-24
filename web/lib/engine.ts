import { randomUUID } from 'node:crypto'
import { StrKey } from '@stellar/stellar-sdk'
import { REASON, STATE, type Chain, type ChainEvent, type ChainInvoice, type DepositRecord, type Position, type Read, type Receipt, type Role, type Sent, type Unclaimed } from './chain.ts'
import type { Db, DepositRow } from './db.ts'
import { ContractError, plain, redact } from './errors.ts'
import { decide, depositId, excessId, isInvoice, namedId } from './match.ts'
import { fromUnits } from './money.ts'
import type { Action, DepositState, Reason } from './types.ts'

export type EngineConfig = {
  collector: string
  intake: string
  startLedger: number
  tokens: { code: string; contract: string }[]
}

export type TokenBalance = { token: string; balance: string; held: string; parked: string; unmatched: string; waiting: string; ok: boolean; problem: string | null }
export type WatcherStatus = { lastLedger: number; lastRunAt: string | null; error: string | null }

const LEASE = 'tick'
const LEASE_MS = 20_000
const PARALLEL = 6
const RETRY_BASE_MS = 5_000
const RETRY_MAX_MS = 600_000
const CREDIT_RECHECK_MS = 30_000
// Ledger time runs a few seconds behind the clock here.
const CLOCK_MARGIN_MS = 6_000

// A deposit only ever moves up this order.
const RANK: Record<DepositState, number> = {
  seen: 0, receipted: 1, parked: 1, claimed: 2, challenged: 3, refunded: 4, credited: 4, sweeping: 5, swept: 6,
}
const REASON_NAMES = Object.fromEntries(Object.entries(REASON).map(([k, v]) => [v, k])) as Record<number, Reason>
const STATE_NAMES = Object.fromEntries(Object.entries(STATE).map(([k, v]) => [v, k])) as Record<number, DepositState>
// The contract is ahead of this copy: read it again instead of showing an error.
const STALE = new Set(['AlreadyReceipted', 'AlreadyParked', 'AlreadySwept', 'AlreadyRefunded', 'AlreadyCredited', 'NotParked', 'NotClaimed', 'NoCreditRequest', 'CreditMismatch', 'TooEarly', 'InvoiceClosed'])

export const retryDelayMs = (attempts: number) => Math.min(RETRY_BASE_MS * 2 ** (attempts - 1), RETRY_MAX_MS)

export type Can = { claim: boolean; credit: boolean; vouch: boolean; challenge: boolean; approve: boolean; settle: boolean; expire: boolean }
type CanInput = Pick<DepositRow, 'state' | 'needs_id' | 'needs_approval' | 'approved' | 'expires_at' | 'ready_at' | 'refund_to'>

// What the contract would allow at `now`.
export function can(d: CanInput, now: number, custodian = !!d.needs_id): Can {
  const parked = d.state === 'parked'
  const claimed = d.state === 'claimed'
  const active = parked || claimed || d.state === 'challenged'
  const expired = d.expires_at !== null && now >= d.expires_at
  const ready = d.ready_at === null || now >= d.ready_at
  return {
    claim: parked && !d.needs_id,
    credit: parked && !expired,
    vouch: parked && custodian,
    challenge: claimed && !ready,
    approve: active && !d.approved,
    settle: (claimed || d.state === 'challenged') && (!!d.approved || (claimed && ready && !d.needs_approval)),
    expire: active && expired && ready && (!d.needs_id || d.refund_to !== null || !!d.approved),
  }
}

export const ACTION_FN: Record<Action, { fn: string; step: string | null }> = {
  claim: { fn: 'claim', step: 'claimed' },
  credit: { fn: 'request_credit', step: 'credit_requested' },
  vouch: { fn: 'vouch', step: 'claimed' },
  challenge: { fn: 'challenge', step: 'challenged' },
  approve: { fn: 'approve', step: 'approved' },
  settle: { fn: 'settle', step: 'refunded' },
  expire: { fn: 'expire', step: 'refunded' },
  register_custodian: { fn: 'register_custodian', step: null },
}

const STEP_EVENTS = new Set(['receipted', 'swept', 'parked', 'claimed', 'challenged', 'approved', 'refunded', 'credit_requested', 'credited'])

export class Engine {
  readonly db: Db
  readonly chain: Chain
  readonly config: EngineConfig
  readonly now: () => number

  constructor(db: Db, chain: Chain, config: EngineConfig, now: () => number = Date.now) {
    this.db = db
    this.chain = chain
    this.config = config
    this.now = now
  }

  code = (token: string) => this.config.tokens.find((t) => t.contract === token)?.code ?? token

  // One pass of all work. Only one pass runs at a time across processes. `busy` means more work is likely waiting.
  async tick(): Promise<{ ran: boolean; busy: boolean }> {
    const holder = randomUUID()
    if (!this.db.claimLease(LEASE, holder, LEASE_MS, this.now())) return { ran: false, busy: false }
    let held = true
    const renewing = setInterval(() => (held = this.db.renewLease(LEASE, holder, LEASE_MS, this.now())), LEASE_MS / 4)
    renewing.unref()
    const status = (error: string | null) =>
      this.db.set('watcher', { lastLedger: this.db.get<number>('through') ?? 0, lastRunAt: new Date(this.now()).toISOString(), error } satisfies WatcherStatus)
    try {
      const busy = await this.work(() => held)
      status(this.db.get<string>('missed') ?? null)
      return { ran: true, busy }
    } catch (e) {
      status(plain(e))
      throw e
    } finally {
      clearInterval(renewing)
      this.db.releaseLease(LEASE, holder)
    }
  }

  private async work(held: () => boolean): Promise<boolean> {
    const ok = await this.readAndCheck()
    await this.refreshDirty()
    const paused = await this.chain.paused()
    this.db.set('paused', paused)
    if (paused) return false
    let moved = 0
    const each = async (rows: DepositRow[], step: (d: DepositRow) => Promise<boolean>) => {
      const queue = [...rows]
      await Promise.all(Array.from({ length: PARALLEL }, async () => {
        for (let d = queue.shift(); d && held(); d = queue.shift()) if (await this.attempt(d, step)) moved++
      }))
    }
    await each(this.due("state = 'seen' AND blocked = 0"), (d) => this.record(d))
    await each(this.due("state = 'parked' AND credit_to IS NOT NULL").filter((d) => can(d, this.now()).credit), (d) => this.acceptCredit(d))
    const past = this.now() - CLOCK_MARGIN_MS
    await each(this.due("state IN ('parked','claimed','challenged')").filter((d) => can(d, past).settle || can(d, past).expire), (d) => this.refund(d, past))
    await each(this.due("state IN ('receipted','credited','sweeping')").filter((d) => ok.has(d.token)), (d) => this.sweep(d))
    return moved > 0
  }

  private due(where: string): DepositRow[] {
    return this.db.all<DepositRow>(
      `SELECT * FROM deposits WHERE ${where} AND (next_attempt_at IS NULL OR next_attempt_at <= ?) ORDER BY arrived_ledger, id`, this.now())
  }

  private async attempt(d: DepositRow, step: (d: DepositRow) => Promise<boolean>): Promise<boolean> {
    try {
      return await step(d)
    } catch (e) {
      const row = this.db.deposit(d.id)!
      const attempts = row.attempts + 1
      const quiet = e instanceof ContractError && STALE.has(e.name)
      if (!quiet) console.error('step failed:', d.id.slice(0, 12), redact(e instanceof Error ? `${e.name}: ${e.message}` : String(e)).slice(0, 200))
      this.db.patch('deposits', d.id, {
        attempts,
        error: quiet ? null : plain(e),
        // A stale copy is worth reading again at once, but not in a tight loop.
        next_attempt_at: quiet && attempts <= 3 ? null : this.now() + retryDelayMs(attempts),
      })
      return quiet
    }
  }

  // Reads each token's books, then every event up to that same ledger, and compares the two.
  // Returns the tokens that are safe to sweep.
  private async readAndCheck(): Promise<Set<string>> {
    const balances: TokenBalance[] = []
    const ok = new Set<string>()
    for (const t of this.config.tokens) {
      const { value: p, ledger } = await this.chain.position(t.contract)
      const through = await this.ingest(ledger)
      const b = this.check(t, p, ledger, through)
      balances.push(b)
      if (b.ok) ok.add(t.contract)
    }
    this.db.set('balances', balances)
    return ok
  }

  private check(t: { code: string; contract: string }, p: Position, ledger: number, through: number): TokenBalance {
    const rows = this.db.all<{ amount: string }>(
      `SELECT arrived_amount AS amount FROM deposits WHERE token = ? AND route = 'contract' AND parent IS NULL AND arrived_ledger <= ?
       AND (state = 'seen' OR recorded_ledger > ?)`, t.contract, ledger, ledger)
    const waiting = rows.reduce((n, r) => n + BigInt(r.amount), 0n)
    const gap = p.unmatched - waiting
    const current = through >= ledger
    const words = `than the payments we have seen. Moving ${t.code} to the treasury has stopped until this is explained.`
    return {
      token: t.code,
      balance: fromUnits(p.balance), held: fromUnits(p.held), parked: fromUnits(p.parked - p.refunded - p.credited),
      unmatched: fromUnits(p.unmatched), waiting: fromUnits(waiting),
      ok: current && gap === 0n,
      problem: !current ? 'The payment history is still being read.'
        : gap > 0n ? `The contract holds ${fromUnits(gap)} ${t.code} more ${words}`
        : gap < 0n ? `The contract holds ${fromUnits(-gap)} ${t.code} less ${words}`
        : null,
    }
  }

  // Saves every event up to `upTo` together with the reading position.
  private async ingest(upTo: number): Promise<number> {
    for (;;) {
      const through = this.db.get<number>('through') ?? 0
      if (through >= upTo) return through
      const cursor = this.db.get<string>('cursor')
      const page = await this.chain.events(cursor ? { cursor } : { start: this.config.startLedger }, upTo)
      if (page.cursor === cursor) return through
      this.db.tx(() => {
        for (const e of page.events) e.kind === 'transfer' ? this.seeTransfer(e) : this.seeCollector(e)
        this.db.set('cursor', page.cursor)
        this.db.set('through', page.through)
        if (page.missed) this.db.set('missed', `Payments in ledgers ${page.missed.from} to ${page.missed.to} are too old to read from the network and need checking by hand.`)
      })
    }
  }

  private seeTransfer(e: Extract<ChainEvent, { kind: 'transfer' }>): void {
    const { collector, intake, tokens } = this.config
    // Collecting from the intake account and paying out are our own moves, not deposits.
    if (e.from === collector || e.from === intake || (e.to !== collector && e.to !== intake)) return
    if (e.amount <= 0n || !tokens.some((t) => t.contract === e.token)) return
    const id = depositId(e.id)
    const refundable = StrKey.isValidEd25519PublicKey(e.from) || StrKey.isValidContract(e.from)
    this.db.run(
      `INSERT OR IGNORE INTO deposits (id, original_tx, route, token, amount, arrived_amount, sender, named, arrived_ledger, arrived_at, blocked, error)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, e.tx, e.to === collector ? 'contract' : 'intake', e.token, String(e.amount), String(e.amount), e.from, namedId(e.muxedId), e.ledger, e.at,
      refundable ? 0 : 1, refundable ? null : 'This payment did not come from an account or a contract, so it cannot be recorded with a sender. It needs checking by hand.')
    this.db.step(id, 'arrived', e.tx, e.at)
  }

  // Mirrors what the contract reports, whoever caused it.
  private seeCollector(e: Extract<ChainEvent, { kind: 'collector' }>): void {
    const { db } = this
    if (e.name === 'custodian_registered') return db.addCustodian(String(e.topics[0]), String(e.data.voucher))
    if (e.name === 'pause_changed') return db.set('paused', e.data.paused === true)
    if (e.name === 'invoice_created' || e.name === 'invoice_changed') {
      const id = String(e.topics[0])
      if (e.name === 'invoice_created') {
        db.run(`INSERT INTO invoices (id, token, amount, created_at, confirmed) VALUES (?, ?, ?, ?, 1)
                ON CONFLICT (id) DO UPDATE SET confirmed = 1, created_at = excluded.created_at`,
          id, String(e.data.token), String(e.data.amount), e.at)
      }
      db.run('UPDATE invoices SET dirty = max(dirty, ?) WHERE id = ?', e.ledger, id)
      return
    }
    if (!STEP_EVENTS.has(e.name)) return
    const id = String(e.topics.at(-1))
    if (e.name === 'parked' || e.name === 'receipted') this.ensureRow(id, e)
    const row = db.deposit(id)
    if (!row) return
    const added = db.step(id, e.name, e.tx, e.at)
    if (e.name === 'parked' || e.name === 'receipted') {
      db.patch('deposits', id, {
        ...(row.state === 'seen' ? { state: e.name, error: null, attempts: 0, next_attempt_at: null } : {}),
        // The first record counts: a credited deposit gets its receipt later.
        recorded_ledger: Math.min(row.recorded_ledger ?? e.ledger, e.ledger),
      })
    }
    if (added || e.ledger > row.read_ledger) db.run('UPDATE deposits SET dirty = max(dirty, ?) WHERE id = ?', e.ledger, id)
  }

  // Creates the row for a deposit first heard of from the contract: usually the extra part of an overpaid invoice.
  private ensureRow(id: string, e: Extract<ChainEvent, { kind: 'collector' }>): void {
    if (this.db.deposit(id)) return
    const { token, amount, sender, tx, named } = e.data
    const parent = this.db.all<DepositRow>('SELECT * FROM deposits WHERE original_tx = ?', String(tx)).find((d) => excessId(d.id) === id)
    this.db.run(
      `INSERT INTO deposits (id, original_tx, route, token, amount, arrived_amount, sender, named, arrived_ledger, arrived_at, parent, state)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, String(tx), parent?.route ?? 'contract', String(token), String(amount), String(amount), String(sender),
      named == null ? parent?.named ?? null : String(named), parent?.arrived_ledger ?? e.ledger, parent?.arrived_at ?? e.at, parent?.id ?? null, e.name)
    this.db.step(id, 'arrived', String(tx), parent?.arrived_at ?? e.at)
  }

  private async refreshDirty(): Promise<void> {
    const deposits = this.db.all<{ id: string }>('SELECT id FROM deposits WHERE dirty > 0')
    const invoices = this.db.all<{ id: string }>('SELECT id FROM invoices WHERE dirty > 0')
    const jobs = [
      ...invoices.map(({ id }) => async () => this.applyInvoice(id, await this.chain.invoice(id))),
      ...deposits.map(({ id }) => async () => void this.applyDeposit(id, await this.chain.deposit(id))),
    ]
    // A rebuilt copy has every record to read, so only a few are read at a time.
    await Promise.all(Array.from({ length: PARALLEL }, async () => {
      for (let job = jobs.shift(); job; job = jobs.shift()) await job()
    }))
  }

  // Copies the contract's record of one deposit. An older reading never replaces a newer one.
  applyDeposit(id: string, { value: { receipt, unclaimed }, ledger }: Read<DepositRecord>): DepositRow {
    this.db.tx(() => {
      const row = this.db.deposit(id)!
      if (ledger < row.read_ledger || (!receipt && !unclaimed)) return
      let state: DepositState = receipt ? (receipt.swept_at === null ? 'receipted' : 'swept') : 'parked'
      if (unclaimed) {
        state = STATE_NAMES[unclaimed.state] ?? 'parked'
        if (state === 'credited' && receipt?.swept_at != null) state = 'swept'
      }
      if (RANK[state] < RANK[row.state]) state = row.state
      const credit_to = unclaimed?.credit_to == null ? null : String(unclaimed.credit_to)
      const changed = state !== row.state || credit_to !== row.credit_to
      const ms = (s: bigint | null | undefined) => (s == null ? null : Number(s) * 1000)
      this.db.patch('deposits', id, {
        state,
        amount: String((receipt ?? unclaimed)!.amount),
        customer: receipt ? String(receipt.customer) : null,
        ...(unclaimed ? {
          reason: REASON_NAMES[unclaimed.reason] ?? null,
          needs_id: Number(unclaimed.needs_id), needs_approval: Number(unclaimed.needs_approval), approved: Number(unclaimed.approved),
          expires_at: ms(unclaimed.expires_at), ready_at: ms(unclaimed.ready_at), refund_to: unclaimed.refund_to, credit_to,
          ...(unclaimed.named == null ? {} : { named: String(unclaimed.named) }),
        } : {}),
        recorded_ledger: row.recorded_ledger ?? ledger,
        read_ledger: ledger,
        dirty: ledger >= row.dirty ? 0 : row.dirty,
        ...(changed ? { error: null, attempts: 0, next_attempt_at: null } : {}),
      })
    })
    return this.db.deposit(id)!
  }

  applyInvoice(id: string, { value, ledger }: Read<ChainInvoice | null>): void {
    this.db.tx(() => {
      const row = this.db.invoice(id)
      if (!row || !value || ledger < row.read_ledger) return
      this.db.patch('invoices', id, {
        token: value.token, amount: String(value.amount), paid: String(value.paid), excess: String(value.excess), cancelled: Number(value.cancelled),
        confirmed: 1, read_ledger: ledger, dirty: ledger >= row.dirty ? 0 : row.dirty,
      })
    })
  }

  // Saves the result of a call that changed one deposit, with its transaction.
  noteCall(id: string, fn: string, sent: Sent): DepositRow {
    const value = sent.value as Receipt | Unclaimed
    const isReceipt = 'customer' in value
    if (fn === 'accept_credit') this.db.step(id, 'receipted', sent.hash, sent.at)
    const kind = { receipt: 'receipted', collect: 'receipted', park: 'parked', collect_unclaimed: 'parked', sweep: 'swept', accept_credit: 'credited' }[fn]
      ?? Object.values(ACTION_FN).find((a) => a.fn === fn)?.step
    if (kind) this.db.step(id, kind, sent.hash, sent.at)
    if (!isReceipt) return this.applyDeposit(id, { value: { receipt: null, unclaimed: value }, ledger: sent.ledger })
    const after = this.applyDeposit(id, { value: { receipt: value, unclaimed: null }, ledger: sent.ledger })
    // A receipt that came from a parked deposit keeps its history.
    if (fn === 'accept_credit' && RANK[after.state] <= RANK.credited) this.db.patch('deposits', id, { state: 'credited', error: null, attempts: 0, next_attempt_at: null })
    return this.db.deposit(id)!
  }

  private async invoiceFor(id: string | null): Promise<ChainInvoice | null> {
    if (id === null || !isInvoice(id)) return null
    const read = await this.chain.invoice(id)
    this.applyInvoice(id, read)
    return read.value
  }

  // Shows an invoice's new total at once. If this read fails, the contract's event brings it on the next pass.
  private refreshInvoice = (id: string) => this.invoiceFor(id).then(() => {}, () => {})

  // Gives a new payment its receipt, or parks it. The contract is read first, so a repeat after a crash changes nothing.
  private async record(d: DepositRow): Promise<boolean> {
    const existing = await this.chain.deposit(d.id)
    if (existing.value.receipt || existing.value.unclaimed) {
      this.applyDeposit(d.id, existing)
      return true
    }
    const decision = decide({
      named: d.named, token: d.token, invoice: await this.invoiceFor(d.named),
      knownCustomer: d.named !== null && this.db.hasCustomer(d.named),
    })
    // The contract is asked too, because an old registration may be missing from this copy.
    const needsId = this.db.isCustodian(d.sender) || (await this.chain.custodian(d.sender)) !== null
    const money = [d.token, BigInt(d.amount), d.sender, d.original_tx]
    const intake = d.route === 'intake'
    const role: Role = intake ? 'intake' : 'operator'
    const [fn, args] = decision.to === 'receipt'
      ? [intake ? 'collect' : 'receipt', [d.id, BigInt(decision.customer), ...money, needsId]]
      : [intake ? 'collect_unclaimed' : 'park', [d.id, ...money, REASON[decision.reason], d.named === null ? null : BigInt(d.named), needsId]]
    this.noteCall(d.id, fn as string, await this.chain.call(role, fn as string, args as unknown[]))
    if (d.named !== null) await this.refreshInvoice(d.named)
    return true
  }

  // Credits a parked payment to the number its sender asked for, when that number is one we can credit.
  private async acceptCredit(d: DepositRow): Promise<boolean> {
    const read = await this.chain.deposit(d.id)
    const row = this.applyDeposit(d.id, read)
    const u = read.value.unclaimed
    if (!u || u.state !== STATE.parked || u.credit_to === null || !can(row, this.now()).credit) return row.state !== d.state
    const wanted = String(u.credit_to)
    const decision = decide({ named: wanted, token: d.token, invoice: await this.invoiceFor(wanted), knownCustomer: this.db.hasCustomer(wanted) })
    if (decision.to === 'park') {
      const why = {
        unknown_id: 'no customer or invoice has it',
        wrong_token: 'that invoice is for a different token',
        invoice_closed: 'that invoice is already paid or cancelled',
      }[decision.reason as 'unknown_id' | 'wrong_token' | 'invoice_closed']
      this.db.patch('deposits', d.id, {
        error: `The sender asked to credit number ${wanted}, but ${why}.`, next_attempt_at: this.now() + CREDIT_RECHECK_MS,
      })
      return false
    }
    this.noteCall(d.id, 'accept_credit', await this.chain.call('operator', 'accept_credit', [d.id, u.credit_to]))
    await this.refreshInvoice(wanted)
    return true
  }

  private async refund(d: DepositRow, at: number): Promise<boolean> {
    const row = this.applyDeposit(d.id, await this.chain.deposit(d.id))
    const allowed = can(row, at)
    if (!allowed.settle && !allowed.expire) return row.state !== d.state
    const fn = allowed.settle ? 'settle' : 'expire'
    this.noteCall(d.id, fn, await this.chain.call('operator', fn, [d.id]))
    return true
  }

  private async sweep(d: DepositRow): Promise<boolean> {
    const read = await this.chain.deposit(d.id)
    const row = this.applyDeposit(d.id, read)
    if (row.state === 'swept') return true
    if (row.state !== 'sweeping') this.db.patch('deposits', d.id, { state: 'sweeping' })
    this.noteCall(d.id, 'sweep', await this.chain.call('operator', 'sweep', [d.id]))
    return true
  }
}
