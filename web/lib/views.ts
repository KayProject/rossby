import { encodeMuxedContractAddress } from '@stellar/stellar-sdk'
import type { Db, DepositRow, InvoiceRow } from './db.ts'
import { can, type TokenBalance, type WatcherStatus } from './engine.ts'
import type { Deployment } from './env.ts'
import { fromUnits } from './money.ts'
import type { Deposit, DepositState, Invoice, InvoiceStatus, Overview, TimelineStep } from './types.ts'

const iso = (ms: number) => new Date(ms).toISOString()
const code = (d: Deployment, contract: string) => d.tokens.find((t) => t.contract === contract)?.code ?? contract

export function depositView(db: Db, d: Deployment, row: DepositRow, now = Date.now()): Deposit {
  const steps = db.steps(row.id)
  return {
    id: row.id,
    originalTx: row.original_tx,
    route: row.route,
    token: code(d, row.token),
    amount: fromUnits(BigInt(row.amount)),
    sender: row.sender,
    namedId: row.named,
    state: row.state,
    arrivedAt: row.arrived_at,
    timeline: steps.map((s) => ({ kind: s.kind as TimelineStep['kind'], at: s.at, tx: s.tx })),
    unclaimed: row.reason === null || row.expires_at === null ? null : {
      reason: row.reason,
      needsId: !!row.needs_id,
      needsApproval: !!row.needs_approval,
      approved: !!row.approved,
      expiresAt: iso(row.expires_at),
      readyAt: row.ready_at === null ? null : iso(row.ready_at),
      refundTo: row.refund_to,
      refundTx: steps.find((s) => s.kind === 'refunded')?.tx ?? null,
      creditTo: row.credit_to,
      can: can(row, now, !!row.needs_id || db.isCustodian(row.sender)),
    },
    error: row.error,
  }
}

export function invoiceStatus(i: Pick<InvoiceRow, 'amount' | 'paid' | 'excess' | 'cancelled'>): InvoiceStatus {
  if (i.cancelled) return 'cancelled'
  if (BigInt(i.excess) > 0n) return 'overpaid'
  if (BigInt(i.paid) >= BigInt(i.amount)) return 'paid'
  return BigInt(i.paid) > 0n ? 'part_paid' : 'open'
}

export function invoiceView(db: Db, d: Deployment, i: InvoiceRow): Invoice {
  const rows = db.all<DepositRow>('SELECT * FROM deposits WHERE named = ? OR customer = ? ORDER BY arrived_at DESC, parent IS NOT NULL', i.id, i.id)
  return {
    id: i.id,
    note: i.note,
    token: code(d, i.token),
    amount: fromUnits(BigInt(i.amount)),
    paid: fromUnits(BigInt(i.paid)),
    excess: fromUnits(BigInt(i.excess)),
    status: invoiceStatus(i),
    payTo: encodeMuxedContractAddress(d.collector, i.id),
    createdAt: i.created_at,
    deposits: rows.map((r) => depositView(db, d, r)),
  }
}

// The counts cover one account's payments. A shared site gives no totals without an account.
export function overviewView(db: Db, d: Deployment, shared: boolean, wallet: string | null): Overview {
  const closed = shared && !wallet
  const states = Object.fromEntries((closed ? [] : db.all<{ state: DepositState; n: number }>(`SELECT state, count(*) AS n FROM deposits ${wallet ? 'WHERE sender = ?' : ''} GROUP BY state`, ...(wallet ? [wallet] : []))).map((r) => [r.state, r.n]))
  const saved = db.get<TokenBalance[]>('balances') ?? []
  return {
    network: 'testnet', shared, collector: d.collector, intake: d.intake, treasury: d.treasury, window: d.window, expiry: d.expiry,
    tokens: d.tokens.map(({ code, contract, issuer, limit }) => ({ code, contract, issuer, limit })),
    balances: closed ? [] : d.tokens.map((t) => saved.find((b) => b.token === t.code) ?? {
      token: t.code, balance: '0', held: '0', parked: '0', unmatched: '0', waiting: '0', ok: false, problem: 'The balance has not been checked yet.',
    }),
    counts: {
      unclaimed: states.parked ?? 0, claimed: (states.claimed ?? 0) + (states.challenged ?? 0), refunded: states.refunded ?? 0, swept: states.swept ?? 0,
    },
    watcher: db.get<WatcherStatus>('watcher') ?? { lastLedger: 0, lastRunAt: null, error: null },
    paused: db.get<boolean>('paused') ?? false,
  }
}
