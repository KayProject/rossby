// Sample answers for every API route, used only when ROSSBY_FIXTURES=1.
import { createHash } from 'node:crypto'
import { Keypair, StrKey, encodeMuxedContractAddress, encodeMuxedAccountToAddress, encodeMuxedAccount } from '@stellar/stellar-sdk'
import { ApiError } from './errors.ts'
import { fromUnits, toUnits } from './money.ts'
import type { ActionRequest, Deposit, DepositState, Invoice, InvoiceStatus, Overview, Reason, TimelineStep, Token } from './types.ts'

const sha = (s: string) => createHash('sha256').update(s).digest()
const hex = (s: string) => sha(s).toString('hex')
const account = (name: string) => Keypair.fromRawEd25519Seed(sha(name)).publicKey()
const contract = (name: string) => StrKey.encodeContract(sha(name))

const COLLECTOR = contract('collector')
const [PAYER, EXCHANGE, WALLET] = [account('payer'), account('exchange'), contract('smart wallet')]
const WINDOW = 120
const EXPIRY = 600
const TOKENS: Token[] = [
  { code: 'XLM', contract: contract('xlm'), issuer: null, limit: '1000' },
  { code: 'USDC', contract: contract('usdc'), issuer: account('issuer'), limit: '500' },
]

type Spec = {
  name: string
  state: DepositState
  /** Seconds since the payment arrived. */
  age: number
  reason?: Reason
  amount?: string
  token?: string
  sender?: string
  named?: string
  route?: Deposit['route']
  needsId?: boolean
  needsApproval?: boolean
  approved?: boolean
  creditTo?: string
  refundTo?: string
  error?: string
  /** Payment this deposit was split from. */
  tx?: string
  steps: [TimelineStep['kind'], number][]
}

const REFUND_M = encodeMuxedAccountToAddress(encodeMuxedAccount(EXCHANGE, '88210'))

const SPECS: Spec[] = [
  { name: 'just seen', state: 'seen', age: 4, named: '1001', amount: '25', steps: [] },
  { name: 'waiting to retry', state: 'seen', age: 40, named: '1002', amount: '12.5', error: 'The Stellar network did not answer. This will be tried again.', steps: [] },
  { name: 'receipted', state: 'receipted', age: 12, named: '1001', amount: '40', steps: [['receipted', 6]] },
  { name: 'sweeping', state: 'sweeping', age: 18, named: '1002', amount: '75.25', route: 'intake', steps: [['receipted', 7]] },
  { name: 'swept', state: 'swept', age: 5400, named: '1001', amount: '120', steps: [['receipted', 6], ['swept', 12]] },
  { name: 'invoice half', state: 'swept', age: 4200, named: '1000000002', amount: '40', steps: [['receipted', 6], ['swept', 12]] },
  { name: 'invoice full', state: 'swept', age: 7200, named: '1000000003', amount: '80', steps: [['receipted', 6], ['swept', 12]] },
  { name: 'invoice over', state: 'swept', age: 190, named: '1000000004', amount: '50', steps: [['receipted', 6], ['swept', 12]] },
  { name: 'excess', state: 'parked', age: 190, named: '1000000004', amount: '15', reason: 'excess', tx: 'invoice over', steps: [['parked', 6]] },
  { name: 'no id', state: 'parked', age: 95, amount: '30', reason: 'no_id', steps: [['parked', 6]] },
  { name: 'from exchange', state: 'parked', age: 150, amount: '64.5', reason: 'no_id', sender: EXCHANGE, needsId: true, route: 'intake', steps: [['parked', 6]] },
  { name: 'unknown id', state: 'parked', age: 220, amount: '18', token: 'XLM', named: '4040', reason: 'unknown_id', sender: WALLET, steps: [['parked', 6]] },
  { name: 'wrong token', state: 'parked', age: 260, amount: '100', token: 'XLM', named: '1000000001', reason: 'wrong_token', steps: [['parked', 6]] },
  { name: 'closed invoice', state: 'claimed', age: 130, amount: '80', named: '1000000003', reason: 'invoice_closed', steps: [['parked', 6], ['claimed', 70]] },
  { name: 'vouched', state: 'claimed', age: 200, amount: '22', reason: 'no_id', sender: EXCHANGE, needsId: true, refundTo: REFUND_M, steps: [['parked', 6], ['claimed', 110]] },
  { name: 'large claim', state: 'claimed', age: 380, amount: '900', reason: 'no_id', needsApproval: true, steps: [['parked', 6], ['claimed', 60]] },
  { name: 'approved claim', state: 'claimed', age: 90, amount: '750', reason: 'no_id', needsApproval: true, approved: true, steps: [['parked', 6], ['claimed', 40], ['approved', 80]] },
  { name: 'challenged', state: 'challenged', age: 330, amount: '45', named: '7777', reason: 'unknown_id', steps: [['parked', 6], ['claimed', 90], ['challenged', 140]] },
  { name: 'expired', state: 'parked', age: 615, amount: '9.75', reason: 'no_id', steps: [['parked', 6]] },
  { name: 'refunded', state: 'refunded', age: 3600, amount: '33', reason: 'no_id', steps: [['parked', 6], ['claimed', 60], ['refunded', 186]] },
  { name: 'refunded to id', state: 'refunded', age: 4000, amount: '210', reason: 'no_id', sender: EXCHANGE, needsId: true, refundTo: REFUND_M, route: 'intake', steps: [['parked', 6], ['claimed', 80], ['refunded', 206]] },
  { name: 'credit requested', state: 'parked', age: 75, amount: '27', reason: 'no_id', creditTo: '4242', error: 'The sender asked to credit number 4242, but no customer or open invoice has it.', steps: [['parked', 6], ['credit_requested', 50]] },
  { name: 'credited', state: 'credited', age: 160, amount: '20', reason: 'no_id', creditTo: '1000000002', steps: [['parked', 6], ['credit_requested', 70], ['receipted', 76], ['credited', 76]] },
]

const iso = (ms: number) => new Date(ms).toISOString()

function build(s: Spec): Deposit {
  const now = Date.now()
  const arrived = now - s.age * 1000
  const step = (kind: TimelineStep['kind'], after: number): TimelineStep => ({
    kind, at: iso(arrived + after * 1000), tx: hex(kind === 'arrived' ? `tx ${s.tx ?? s.name}` : `${kind === 'credited' ? 'receipted' : kind} ${s.name}`),
  })
  const at = (kind: string) => s.steps.find((x) => x[0] === kind)?.[1]
  const claimedAt = at('claimed')
  const expiresAt = arrived + ((at('parked') ?? 0) + EXPIRY) * 1000
  const readyAt = claimedAt === undefined ? null : arrived + (claimedAt + WINDOW) * 1000
  const active = ['parked', 'claimed', 'challenged'].includes(s.state)
  const { needsId = false, needsApproval = false, approved = false } = s
  return {
    id: hex(`deposit ${s.name}`),
    originalTx: hex(`tx ${s.tx ?? s.name}`),
    route: s.route ?? 'contract',
    token: s.token ?? 'USDC',
    amount: s.amount ?? '10',
    sender: s.sender ?? PAYER,
    namedId: s.named ?? null,
    state: s.state,
    arrivedAt: iso(arrived),
    timeline: [step('arrived', 0), ...s.steps.map(([k, t]) => step(k, t))],
    unclaimed: s.reason
      ? {
          reason: s.reason, needsId, needsApproval, approved,
          expiresAt: iso(expiresAt),
          readyAt: readyAt === null ? null : iso(readyAt),
          refundTo: s.refundTo ?? null,
          refundTx: s.state === 'refunded' ? hex(`refunded ${s.name}`) : null,
          creditTo: s.creditTo ?? null,
          can: {
            claim: s.state === 'parked' && !needsId,
            credit: s.state === 'parked' && now < expiresAt,
            vouch: s.state === 'parked' && needsId,
            challenge: s.state === 'claimed' && now < readyAt!,
            approve: active && !approved,
            settle: ['claimed', 'challenged'].includes(s.state) && (approved || (s.state === 'claimed' && now >= readyAt! && !needsApproval)),
            expire: active && now >= expiresAt && now >= (readyAt ?? 0) && (!needsId || !!s.refundTo || approved),
          },
        }
      : null,
    error: s.error ?? null,
  }
}

const all = () => SPECS.map(build).sort((a, b) => b.arrivedAt.localeCompare(a.arrivedAt))

export const deposits = (view: 'unclaimed' | 'all', sender: string | null = null) =>
  all().filter((d) => (!sender || d.sender === sender) && (view === 'all' || ['parked', 'claimed', 'challenged'].includes(d.state)))

export function depositsBy(id: string): Deposit[] {
  const found = all().filter((d) => d.id === id || d.originalTx === id)
  if (!found.length) throw new ApiError(404, 'No payment with this number or transaction has reached us.')
  return found
}

const INVOICES: [string, string, string, string, string, InvoiceStatus, string, number][] = [
  ['1000000001', 'Workshop seats, March', '150', '0', '0', 'open', 'USDC', 3000],
  ['1000000002', 'Website care, first half', '100', '60', '0', 'part_paid', 'USDC', 9000],
  ['1000000003', 'Print run of 200 cards', '80', '80', '0', 'paid', 'USDC', 9600],
  ['1000000004', 'Studio day', '50', '50', '15', 'overpaid', 'USDC', 9900],
  ['1000000005', 'Sample order', '300', '0', '0', 'cancelled', 'XLM', 12000],
]

export const invoices = (): Invoice[] => {
  const ds = all()
  return INVOICES.map(([id, note, amount, paid, excess, status, token, age]) => ({
    id, note, token, amount, paid, excess, status,
    payTo: encodeMuxedContractAddress(COLLECTOR, id),
    createdAt: iso(Date.now() - age * 1000),
    deposits: ds.filter((d) => d.namedId === id || (d.state === 'credited' && d.unclaimed?.creditTo === id)),
  }))
}

export function invoice(id: string): Invoice {
  const found = invoices().find((i) => i.id === id)
  if (!found) throw new ApiError(404, 'There is no invoice with this number.')
  return found
}

export const createInvoice = (token: string, amount: string, note: string): Invoice => ({
  ...invoice('1000000001'), note, amount, token, createdAt: iso(Date.now()), deposits: [],
})

export function cancelInvoice(id: string): Invoice {
  const i = invoice(id)
  if (i.paid !== '0') throw new ApiError(409, 'This invoice has payments, so it cannot be cancelled.')
  return { ...i, status: 'cancelled' }
}

const sum = (ds: Deposit[]) => fromUnits(ds.reduce((n, d) => n + toUnits(d.amount), 0n))

export function overview(shared: boolean, wallet: string | null): Overview {
  const ds = all()
  const count = (...states: DepositState[]) => ds.filter((d) => (!wallet || d.sender === wallet) && states.includes(d.state)).length
  return {
    network: 'testnet', shared, collector: COLLECTOR, intake: account('intake'), treasury: account('treasury'),
    window: WINDOW, expiry: EXPIRY, tokens: TOKENS,
    balances: TOKENS.map((t) => {
      const own = ds.filter((d) => d.token === t.code)
      const waiting = own.filter((d) => d.state === 'seen')
      const parked = own.filter((d) => ['parked', 'claimed', 'challenged'].includes(d.state))
      const held = own.filter((d) => ['parked', 'claimed', 'challenged', 'receipted', 'sweeping', 'credited'].includes(d.state))
      const short = t.code === 'XLM'
      return {
        token: t.code, held: sum(held), parked: sum(parked), waiting: sum(waiting),
        balance: sum([...held, ...waiting, ...(short ? [{ amount: '5' } as Deposit] : [])]),
        unmatched: short ? '5' : sum(waiting), ok: !short,
        problem: short ? 'The contract holds 5 XLM more than the payments we have seen. Moving XLM to the treasury has stopped until this is explained.' : null,
      }
    }),
    counts: { unclaimed: count('parked'), claimed: count('claimed', 'challenged'), refunded: count('refunded'), swept: count('swept') },
    watcher: { lastLedger: 6400951, lastRunAt: iso(Date.now() - 3000), error: null },
    paused: false,
  }
}

export const act = (r: ActionRequest) => ({ hash: hex(`${r.action} ${Date.now()}`), deposit: r.deposit ? depositsBy(r.deposit)[0] : null })
export const hash = () => ({ hash: hex(`sent ${Date.now()}`) })
export const xdr = () => ({ xdr: Buffer.from('sample transaction, not for signing').toString('base64') })
