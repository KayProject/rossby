// Shapes shared by the API and the screens. Amounts are decimal strings; ids are strings.
export type Token = { code: string; contract: string; issuer: string | null; limit: string }

export type Reason = 'no_id' | 'unknown_id' | 'invoice_closed' | 'wrong_token' | 'excess'
export type DepositState =
  | 'seen' | 'receipted' | 'sweeping' | 'swept'
  | 'parked' | 'claimed' | 'challenged' | 'refunded' | 'credited'

export type TimelineStep = {
  kind: 'arrived' | 'receipted' | 'swept' | 'parked' | 'claimed' | 'challenged' | 'approved' | 'refunded' | 'credit_requested' | 'credited'
  at: string
  tx: string | null
}

export type Deposit = {
  id: string
  originalTx: string
  /** Which address was paid: the contract (W or C) or the intake account (M or G). */
  route: 'contract' | 'intake'
  token: string
  amount: string
  sender: string
  /** Customer or invoice number carried by the payment, if any. */
  namedId: string | null
  state: DepositState
  arrivedAt: string
  timeline: TimelineStep[]
  /** On a shared site: another visitor started this, so the demo buttons are not for you. */
  locked?: true
  unclaimed: null | {
    reason: Reason
    needsId: boolean
    needsApproval: boolean
    approved: boolean
    expiresAt: string
    readyAt: string | null
    refundTo: string | null
    refundTx: string | null
    /** Customer or invoice number the payer asked to credit instead of a refund. */
    creditTo: string | null
    /** What can happen now, already checked against the clock. */
    can: { claim: boolean; credit: boolean; vouch: boolean; challenge: boolean; approve: boolean; settle: boolean; expire: boolean }
  }
  error: string | null
}

export type InvoiceStatus = 'open' | 'part_paid' | 'paid' | 'overpaid' | 'cancelled'
export type Invoice = {
  id: string
  note: string
  token: string
  amount: string
  paid: string
  excess: string
  status: InvoiceStatus
  /** W address that carries this invoice's number. */
  payTo: string
  createdAt: string
  deposits: Deposit[]
  /** On a shared site: this browser did not create it. */
  locked?: true
}

export type Balance = {
  token: string
  balance: string
  held: string
  parked: string
  unmatched: string
  waiting: string
  ok: boolean
  problem: string | null
}

export type Overview = {
  network: 'testnet'
  /** Set when many visitors use the same demo. */
  shared?: true
  demo: boolean
  collector: string
  intake: string
  treasury: string
  /** Seconds. */
  window: number
  expiry: number
  tokens: Token[]
  balances: Balance[]
  counts: { unclaimed: number; claimed: number; refunded: number; swept: number }
  watcher: { lastLedger: number; lastRunAt: string | null; error: string | null }
  paused: boolean
}

export type Action = 'claim' | 'credit' | 'register_custodian' | 'vouch' | 'challenge' | 'approve' | 'settle' | 'expire'
export type ActionRequest = {
  action: Action
  deposit?: string
  /** For vouch: the customer number at the custodian. For credit: the customer or invoice number here. */
  customerId?: string
  /** Voucher key, for register_custodian. */
  voucher?: string
}
export type PayKind = 'customer' | 'no_id' | 'unknown_id' | 'from_exchange' | 'invoice'
