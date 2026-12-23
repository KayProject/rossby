import type { Deposit, Overview } from '@/lib/types'
import { toUnits } from './format'

const HORIZON = 'https://horizon-testnet.stellar.org'

export type Transfer = { from: string | null; to: string; amount: string; code: string; issuer: string | null }
export type PaymentCheck =
  | { result: 'match' | 'mismatch'; transfer: Transfer; sender: boolean; amount: boolean; token: boolean; part: boolean }
  | { result: 'mismatch'; transfer: null; why: string }
  | { result: 'unchecked'; why: string }

type Row = Record<string, unknown>
const text = (v: unknown) => (typeof v === 'string' ? v : null)

class NotFound extends Error {}

async function read(path: string, signal: AbortSignal): Promise<Row> {
  const res = await fetch(HORIZON + path, { signal })
  if (res.status === 404) throw new NotFound()
  if (!res.ok) throw new Error(`Horizon answered ${res.status}`)
  return res.json()
}
const rows = (page: Row) => ((page._embedded as { records?: Row[] } | undefined)?.records ?? [])

function transfer(row: Row, from: string | null, to: string | null): Transfer | null {
  const amount = text(row.amount)
  if (!amount || !to) return null
  return { from, to, amount, code: row.asset_type === 'native' ? 'XLM' : (text(row.asset_code) ?? '?'), issuer: text(row.asset_issuer) }
}

// Every movement of money in a transaction: payments and contract transfers name both sides.
// Effects list each side on its own, so a credit is paired with the debit of the same operation, token and amount.
export function transfersOf(operations: Row[], effects: Row[]): Transfer[] {
  const found: (Transfer | null)[] = []
  for (const op of operations) {
    if (op.type === 'payment') found.push(transfer(op, text(op.from), text(op.to)))
    for (const change of (op.asset_balance_changes as Row[] | undefined) ?? [])
      if (change.type === 'transfer') found.push(transfer(change, text(change.from), text(change.to)))
  }
  const known = found.filter((t) => t !== null)
  if (known.length) return known

  const operation = (e: Row) => String(e.id).split('-')[0]
  const side = (e: Row) => text(e.contract) ?? text(e.account)
  const debits = effects.filter((e) => e.type === 'account_debited' || e.type === 'contract_debited')
  return effects
    .filter((e) => e.type === 'account_credited' || e.type === 'contract_credited')
    .map((credit) => {
      const from = debits.find(
        (d) => operation(d) === operation(credit) && d.amount === credit.amount && d.asset_code === credit.asset_code && d.asset_issuer === credit.asset_issuer,
      )
      return transfer(credit, from ? side(from) : null, side(credit))
    })
    .filter((t) => t !== null)
}

// Compares the record with what the public ledger says happened. `siblings` are the records made from the same transaction.
export function compare(deposit: Deposit, overview: Overview, transfers: Transfer[], siblings: Deposit[]): PaymentCheck {
  const destination = deposit.route === 'contract' ? overview.collector : overview.intake
  const arrived = transfers.filter((t) => t.to === destination)
  if (!arrived.length) return { result: 'mismatch', transfer: null, why: 'The original transaction did not pay this address.' }

  const token = overview.tokens.find((t) => t.code === deposit.token)
  const recorded = toUnits(deposit.amount)
  const extra = siblings
    .filter((d) => d.id !== deposit.id && d.unclaimed?.reason === 'excess')
    .reduce((sum, d) => sum + toUnits(d.amount), 0n)

  const judged = arrived.map((t) => {
    const paid = toUnits(t.amount)
    // An overpayment is split in two: the part that was due and the extra.
    const part = paid !== recorded && (deposit.unclaimed?.reason === 'excess' ? recorded < paid : extra > 0n && recorded + extra === paid)
    return {
      transfer: t,
      sender: t.from === deposit.sender,
      amount: paid === recorded || part,
      token: !!token && t.code === token.code && t.issuer === token.issuer,
      part,
    }
  })
  const score = (j: (typeof judged)[number]) => Number(j.sender) + Number(j.amount) + Number(j.token)
  const best = judged.reduce((a, b) => (score(b) > score(a) ? b : a))
  return { result: score(best) === 3 ? 'match' : 'mismatch', ...best }
}

export async function checkOriginalPayment(deposit: Deposit, overview: Overview, signal: AbortSignal): Promise<PaymentCheck> {
  if (!/^[0-9a-f]{64}$/i.test(deposit.originalTx)) return { result: 'unchecked', why: 'The record has no valid transaction number to look up.' }
  try {
    const path = `/transactions/${deposit.originalTx}`
    const [tx, operations, effects, same] = await Promise.all([
      read(path, signal),
      read(`${path}/operations?limit=200`, signal),
      read(`${path}/effects?limit=200`, signal),
      fetch(`/api/deposits/${deposit.originalTx}`, { signal })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null) as Promise<{ deposits?: Deposit[] } | null>,
    ])
    if (tx.successful !== true) return { result: 'mismatch', transfer: null, why: 'The original transaction failed, so no money moved.' }
    return compare(deposit, overview, transfersOf(rows(operations), rows(effects)), same?.deposits ?? [])
  } catch (e) {
    if (e instanceof NotFound) return { result: 'unchecked', why: 'The public testnet record does not have this transaction. Testnet history is cleared from time to time.' }
    return { result: 'unchecked', why: 'The public testnet record cannot be reached right now.' }
  }
}
