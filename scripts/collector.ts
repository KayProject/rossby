// Reads the collector's records and names its refusals. Nothing here needs a key.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { contract, scValToNative, xdr } from '@stellar/stellar-sdk'
import { ROOT, addr, bytes, simulate, u64 } from './stellar.ts'

export const REASON = { noId: 1, unknownId: 2, invoiceClosed: 3, wrongToken: 4, excess: 5 } as const
export const STATES = ['', 'parked', 'claimed', 'challenged', 'refunded', 'credited'] as const

export type Receipt = { customer: bigint; token: string; amount: bigint; sender: string; tx: Uint8Array; received_at: bigint; swept_at?: bigint | null }
export type Unclaimed = {
  token: string; amount: bigint; sender: string; tx: Uint8Array; reason: number; named?: bigint | null; needs_id: boolean; needs_approval: boolean
  approved: boolean; state: number; parked_at: bigint; expires_at: bigint; ready_at?: bigint | null; refund_to?: string | null
  refunded_at?: bigint | null; credit_to?: bigint | null
}
export type Invoice = { token: string; amount: bigint; paid: bigint; excess: bigint; cancelled: boolean; created_at: bigint }
export type Position = Record<'balance' | 'held' | 'unmatched' | 'receipted' | 'swept' | 'parked' | 'refunded' | 'credited', bigint>
export type Config = {
  admin: string; operator: string; intake: string; treasury: string; tokens: string[]; limits: bigint[]; window: bigint; expiry: bigint
}

// `source` only fills in the transaction form; any account id works.
export function views(collector: string, source: string) {
  const read = async <T>(fn: string, ...args: xdr.ScVal[]) => scValToNative(await simulate(source, collector, fn, args)) as T
  return {
    receipt: (deposit: string) => read<Receipt | null>('get_receipt', bytes(deposit)),
    unclaimed: (deposit: string) => read<Unclaimed | null>('get_unclaimed', bytes(deposit)),
    invoice: (id: string) => read<Invoice | null>('get_invoice', u64(BigInt(id))),
    custodian: (account: string) => read<string | null>('get_custodian', addr(account)),
    excessId: async (deposit: string) => Buffer.from(await read<Uint8Array>('excess_id', bytes(deposit))).toString('hex'),
    position: (token: string) => read<Position>('position', addr(token)),
    config: () => read<Config>('config'),
  }
}

export function invoiceStatus(i: Invoice) {
  if (i.cancelled) return 'cancelled'
  if (i.excess > 0n) return 'overpaid'
  if (i.paid >= i.amount) return 'paid'
  return i.paid > 0n ? 'part_paid' : 'open'
}

let names: Map<number, string> | undefined
export function errorName(code: number) {
  names ??= new Map(contract.Spec.fromWasm(readFileSync(join(ROOT, 'contracts/wasm/rossby_collector.wasm'))).errorCases()
    .map((c) => [Number(c.value), String(c.name)]))
  return names.get(code) ?? `error ${code}`
}

// Whole units as text, with up to seven decimals.
export function toUnits(n: bigint) {
  const [sign, digits] = n < 0n ? ['-', -n] : ['', n]
  const rest = (digits % 10_000_000n).toString().padStart(7, '0').replace(/0+$/, '')
  return `${sign}${digits / 10_000_000n}${rest ? `.${rest}` : ''}`
}
export function fromUnits(text: string) {
  const m = /^(\d+)(?:\.(\d{1,7}))?$/.exec(text)
  if (!m) throw new Error(`not an amount: ${text}`)
  return BigInt(m[1]) * 10_000_000n + BigInt((m[2] ?? '').padEnd(7, '0'))
}
