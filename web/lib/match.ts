import { createHash } from 'node:crypto'
import type { ChainInvoice } from './chain.ts'
import type { Reason } from './types.ts'

export const FIRST_INVOICE = 1_000_000_000n
const U64 = 1n << 64n

export const depositId = (eventId: string) => createHash('sha256').update(eventId).digest('hex')
export const excessId = (deposit: string) => createHash('sha256').update(Buffer.from(deposit, 'hex')).update('excess').digest('hex')

// The number a payment carries. Only a u64, or text that is exactly a number, counts.
export function namedId(muxedId: unknown): string | null {
  if (typeof muxedId === 'bigint') return muxedId >= 0n && muxedId < U64 ? String(muxedId) : null
  if (typeof muxedId === 'string' && /^[1-9]\d{0,19}$/.test(muxedId) && BigInt(muxedId) < U64) return muxedId
  return null
}

export const isInvoice = (id: string | bigint) => BigInt(id) >= FIRST_INVOICE

export type Decision = { to: 'receipt'; customer: string } | { to: 'park'; reason: Reason }

// Decides what a payment is for. `invoice` is the contract's record when the number is an invoice number.
export function decide(p: { named: string | null; token: string; knownCustomer: boolean; invoice: ChainInvoice | null }): Decision {
  if (p.named === null) return { to: 'park', reason: 'no_id' }
  if (!isInvoice(p.named)) return p.knownCustomer ? { to: 'receipt', customer: p.named } : { to: 'park', reason: 'unknown_id' }
  if (!p.invoice) return { to: 'park', reason: 'unknown_id' }
  if (p.invoice.cancelled || p.invoice.paid >= p.invoice.amount) return { to: 'park', reason: 'invoice_closed' }
  if (p.invoice.token !== p.token) return { to: 'park', reason: 'wrong_token' }
  return { to: 'receipt', customer: p.named }
}
