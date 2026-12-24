// What the engine needs from the network. lib/stellar.ts is the real one; tests use a fake.
export type Role = 'admin' | 'operator' | 'intake' | 'exchange' | 'payer' | 'custodian' | 'voucher'

export const REASON = { no_id: 1, unknown_id: 2, invoice_closed: 3, wrong_token: 4, excess: 5 } as const
export const STATE = { parked: 1, claimed: 2, challenged: 3, refunded: 4, credited: 5 } as const

export type Receipt = {
  customer: bigint
  token: string
  amount: bigint
  sender: string
  received_at: bigint
  swept_at: bigint | null
}
export type Unclaimed = {
  token: string
  amount: bigint
  sender: string
  reason: number
  named: bigint | null
  needs_id: boolean
  needs_approval: boolean
  approved: boolean
  state: number
  parked_at: bigint
  expires_at: bigint
  ready_at: bigint | null
  refund_to: string | null
  refunded_at: bigint | null
  credit_to: bigint | null
}
export type ChainInvoice = { token: string; amount: bigint; paid: bigint; excess: bigint; cancelled: boolean; created_at: bigint }
export type Position = { balance: bigint; held: bigint; unmatched: bigint; parked: bigint; refunded: bigint; credited: bigint }

/** `ledger` is the ledger a read reflects, or the one a transaction landed in. */
export type Read<T> = { value: T; ledger: number }
export type DepositRecord = { receipt: Receipt | null; unclaimed: Unclaimed | null }
export type Sent = { hash: string; at: string; ledger: number; value: unknown }

type EventBase = { id: string; ledger: number; at: string; tx: string }
export type ChainEvent =
  | (EventBase & { kind: 'transfer'; token: string; from: string; to: string; amount: bigint; muxedId: unknown })
  /** Byte values arrive as hex text. */
  | (EventBase & { kind: 'collector'; name: string; topics: unknown[]; data: Record<string, unknown> })

export type EventPage = {
  events: ChainEvent[]
  /** Pass back to continue. */
  cursor: string
  /** Every ledger up to this one has been read. */
  through: number
  /** Set when older ledgers were no longer available. */
  missed: { from: number; to: number } | null
}

export type Chain = {
  /** Events after `cursor` (or from `start`), up to and including ledger `upTo`. */
  events(after: { cursor: string } | { start: number }, upTo: number): Promise<EventPage>
  position(token: string): Promise<Read<Position>>
  deposit(id: string): Promise<Read<DepositRecord>>
  invoice(id: string): Promise<Read<ChainInvoice | null>>
  paused(): Promise<boolean>
  /** The key an exchange account registered, or null. */
  custodian(account: string): Promise<string | null>
  /** Signs with a server key, sends one collector call and waits for its result. */
  call(role: Role, fn: string, args: unknown[]): Promise<Sent>
}
