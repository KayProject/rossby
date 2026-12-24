import { scValToNative, xdr } from '@stellar/stellar-sdk'
import type { ChainEvent, DepositRecord, Read } from './chain.ts'
import { excessId, isInvoice } from './match.ts'

// The network drops contract events after about a week. Our own calls stay readable in Horizon, and they name every record.
type Operation = { id: string; type: string; function?: string; transaction_successful: boolean; transaction_hash: string; created_at: string; parameters?: { value: string }[] }
type Page = { _embedded: { records: Operation[] } }
export type ReadPage = (url: string) => Promise<Page>

const EVENT: Record<string, string> = { sweep: 'swept', settle: 'refunded', expire: 'refunded', challenge: 'challenged', approve: 'approved' }
const LIMIT = 200

const plainValue = (text: string): unknown => {
  const v = scValToNative(xdr.ScVal.fromXDR(text, 'base64'))
  return v instanceof Uint8Array ? Buffer.from(v).toString('hex') : v
}

/** The collector events that one of our calls caused. */
export async function eventsOf(op: Operation, collector: string, deposit: (id: string) => Promise<Read<DepositRecord>>): Promise<ChainEvent[]> {
  if (op.type !== 'invoke_host_function' || !op.transaction_successful || !op.parameters?.length) return []
  const [contract, fn, ...a] = op.parameters.map((p) => plainValue(p.value)) as any[]
  if (contract !== collector) return []
  const base = { kind: 'collector' as const, id: op.id, ledger: Number(BigInt(op.id) >> 32n), at: new Date(op.created_at).toISOString(), tx: op.transaction_hash }
  const event = (name: string, topics: unknown[], data: Record<string, unknown> = {}): ChainEvent => ({ ...base, name, topics, data })
  if (fn === 'receipt' || fn === 'collect') {
    const [id, customer, token, amount, sender, tx] = a
    const out = [event('receipted', [customer, id], { token, amount, sender, tx })]
    // An overpaid invoice leaves a second record under its own number.
    if (isInvoice(customer)) {
      const rest = (await deposit(excessId(id))).value.unclaimed
      if (rest) out.push(event('parked', [excessId(id)], { token, amount: rest.amount, sender, tx, named: customer }))
      out.push(event('invoice_changed', [customer]))
    }
    return out
  }
  if (fn === 'park' || fn === 'collect_unclaimed') {
    const [id, token, amount, sender, tx, , named] = a
    return [event('parked', [id], { token, amount, sender, tx, named }), ...(named != null && isInvoice(named) ? [event('invoice_changed', [named])] : [])]
  }
  if (fn === 'accept_credit') {
    const [id, customer] = a
    const out = [event('credited', [id]), event('receipted', [customer, id])]
    if (isInvoice(customer)) {
      const { unclaimed } = (await deposit(excessId(id))).value
      if (unclaimed) out.push(event('parked', [excessId(id)], { token: unclaimed.token, amount: unclaimed.amount, sender: unclaimed.sender, named: customer, creditOf: id }))
      out.push(event('invoice_changed', [customer]))
    }
    return out
  }
  if (fn === 'create_invoice') return [event('invoice_created', [a[0]], { token: a[1], amount: a[2] }), event('invoice_changed', [a[0]])]
  if (fn === 'cancel_invoice') return [event('invoice_changed', [a[0]])]
  if (fn === 'register_custodian') return [event('custodian_registered', [a[0]], { voucher: a[1] })]
  return EVENT[fn] ? [event(EVENT[fn], [a[0]])] : []
}

const readPage: ReadPage = async (url) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000) })
  if (!res.ok) throw new Error(`Horizon answered ${res.status}`)
  return (await res.json()) as Page
}

/** Rebuilds the collector events of ledgers `from` to `to` from the calls our accounts made. */
export async function history(o: {
  horizonUrl: string; collector: string; accounts: string[]; from: number; to: number
  deposit: (id: string) => Promise<Read<DepositRecord>>; read?: ReadPage
}): Promise<ChainEvent[]> {
  const end = BigInt(o.to + 1) << 32n
  const out: ChainEvent[] = []
  for (const account of new Set(o.accounts)) {
    let cursor = String(BigInt(o.from) << 32n)
    for (;;) {
      const page = await (o.read ?? readPage)(`${o.horizonUrl}/accounts/${account}/operations?order=asc&limit=${LIMIT}&cursor=${cursor}`)
      const records = page._embedded.records
      for (const op of records) if (BigInt(op.id) < end) out.push(...(await eventsOf(op, o.collector, o.deposit)))
      const last = records.at(-1)
      if (records.length < LIMIT || BigInt(last!.id) >= end) break
      cursor = last!.id
    }
  }
  // A credited payment's leftover belongs to the same original transaction as the payment.
  const paid = new Map(out.flatMap((e) => (e.kind === 'collector' && e.name === 'parked' && e.data.tx ? [[String(e.topics[0]), e.data.tx]] : [])))
  for (const e of out) {
    if (e.kind !== 'collector' || e.name !== 'parked' || e.data.tx) continue
    e.data.tx = paid.get(String(e.data.creditOf)) ?? e.tx
  }
  return out.sort((a, b) => a.ledger - b.ledger)
}
