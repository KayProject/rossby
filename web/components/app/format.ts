import type { Deposit, DepositState, TimelineStep } from '@/lib/types'

// Amounts stay strings: grouping and trimming only, no floating point.
export function formatAmount(value: string): string {
  const [whole = '0', part = ''] = value.replace(/^-/, '').split('.')
  const digits = part.replace(/0+$/, '')
  const sign = value.startsWith('-') ? '-' : ''
  return sign + whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (digits ? `.${digits}` : '')
}

// A decimal string as a whole number of the smallest unit (7 decimals).
export function toUnits(value: string): bigint {
  const negative = value.startsWith('-')
  const [whole = '0', part = ''] = value.replace('-', '').split('.')
  const units = BigInt(whole || '0') * 10_000_000n + BigInt(part.slice(0, 7).padEnd(7, '0'))
  return negative ? -units : units
}

// Time only for today; date and time for anything else.
export function clock(iso: string): string {
  const d = new Date(iso)
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : day(iso)
}
export const day = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

export const shortId = (id: string, head = 6, tail = 6) =>
  id.length > head + tail + 3 ? `${id.slice(0, head)}…${id.slice(-tail)}` : id

/** The connected wallet in the bar: first six characters, three dots, last four. */
export const walletId = (address: string) => `${address.slice(0, 6)}...${address.slice(-4)}`

const unit = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

/** Seconds as words: "2 minutes", "24 hours", "30 days". */
export function duration(seconds: number): string {
  if (seconds >= 172800 && seconds % 86400 === 0) return unit(seconds / 86400, 'day')
  if (seconds >= 3600 && seconds % 3600 === 0) return unit(seconds / 3600, 'hour')
  if (seconds >= 60 && seconds % 60 === 0) return unit(seconds / 60, 'minute')
  return unit(seconds, 'second')
}

/** Milliseconds left as a short countdown: "2 d 4 h", "3 h 12 min", "1:09". */
export function timeLeft(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000))
  if (s >= 86400) return `${Math.floor(s / 86400)} d ${Math.floor((s % 86400) / 3600)} h`
  if (s >= 3600) return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** The same countdown in words, rounded up so it changes once a minute. */
export function timeLeftWords(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000))
  if (s >= 86400) return `${unit(Math.floor(s / 86400), 'day')} ${unit(Math.floor((s % 86400) / 3600), 'hour')}`
  if (s >= 3600) return `${unit(Math.floor(s / 3600), 'hour')} ${unit(Math.floor((s % 3600) / 60), 'minute')}`
  return s > 60 ? `about ${unit(Math.ceil(s / 60), 'minute')}` : 'less than a minute'
}

const spell = (part: string) => [...part].join(' ')
/** The end of an address or code, letter by letter. */
export const spokenEnd = (id: string, tail = 6) => spell(id.slice(-tail))
/** A shortened address or code the way it should be heard. */
export const spokenId = (id: string, head = 6, tail = 6) =>
  id.length > head + tail + 3 ? `${/^[0-9a-f]{64}$/.test(id) ? 'code' : 'address'} starting ${spell(id.slice(0, head))}, ending ${spokenEnd(id, tail)}` : id

const FIRST_INVOICE = 1_000_000_000n
/** "invoice 1000000001" or "customer 1001", by the range the number falls in. */
export function nameOfNumber(id: string): string {
  return /^\d+$/.test(id) && BigInt(id) >= FIRST_INVOICE ? `invoice ${id}` : `customer ${id}`
}

export const stateWords: Record<DepositState, string> = {
  seen: 'Just arrived',
  receipted: 'Matched',
  sweeping: 'Moving to treasury',
  swept: 'In treasury',
  parked: 'Unclaimed',
  claimed: 'Refund requested',
  challenged: 'On hold',
  refunded: 'Sent back',
  credited: 'Credited',
}

/** What to say when a payment changes. Short steps on the way to the treasury stay quiet. */
export function newsOf(d: Deposit): { id: string; name: string; word: string } {
  const u = d.unclaimed
  const word = d.state === 'seen' || d.state === 'receipted' || d.state === 'sweeping' ? ''
    : u?.can.settle || u?.can.expire ? 'Ready to send back'
    : u?.approved && d.state !== 'refunded' ? 'Refund approved'
    : u?.creditTo && d.state === 'parked' ? 'The sender asked for credit'
    : stateWords[d.state]
  return { id: d.id, name: `${formatAmount(d.amount)} ${d.token}`, word }
}

/** Why a payment could not be matched, in one plain sentence. */
export function reasonText(d: Deposit): string {
  const named = d.namedId ? nameOfNumber(d.namedId) : null
  switch (d.unclaimed?.reason) {
    case 'no_id':
      return 'It came without a customer or invoice number.'
    case 'unknown_id':
      return named ? `It names ${named}, which is not on record.` : 'It names a number that is not on record.'
    case 'invoice_closed':
      return `It names ${named ?? 'an invoice'}, which is already paid or cancelled.`
    case 'wrong_token':
      return `It was paid in ${d.token}, and ${named ?? 'the invoice'} asks for another token.`
    case 'excess':
      return `It is the part paid above what ${named ?? 'the invoice'} asked for.`
    default:
      return ''
  }
}

/** The payer's request to use the money for a customer or invoice, and where it stands. Null when there is none. */
export function creditText(d: Deposit): string | null {
  const to = d.unclaimed?.creditTo
  if (!to) return null
  if (d.state === 'credited' || d.timeline.some((s) => s.kind === 'credited')) return `Credited to ${nameOfNumber(to)}, as the sender asked.`
  if (d.state !== 'parked') return null
  return d.error
    ? `The request to credit ${nameOfNumber(to)} is waiting. ${d.error}`
    : `The sender asked to use it for ${nameOfNumber(to)}. It is accepted as soon as the number is checked.`
}

/** The next moment that matters for an unclaimed payment. */
export function nextMoment(d: Deposit): { at: string; before: string; after: string } | null {
  const u = d.unclaimed
  if (!u || d.state === 'refunded' || d.state === 'credited' || (d.state !== 'parked' && d.state !== 'claimed' && d.state !== 'challenged')) return null
  if (d.state === 'claimed' && u.approved) return { at: new Date(0).toISOString(), before: '', after: 'Ready to send back' }
  if (d.state === 'claimed' && !u.needsApproval && u.readyAt) return { at: u.readyAt, before: 'Can be sent back in', after: 'Ready to send back' }
  const held = u.needsId && !u.refundTo && !u.approved
  return { at: u.expiresAt, before: 'Claim time ends in', after: held ? 'Needs approval to go back' : 'Ready to go back' }
}

export const stepWords: Record<TimelineStep['kind'], string> = {
  arrived: 'Payment arrived',
  receipted: 'Matched and receipted',
  swept: 'Moved to the treasury',
  parked: 'Set aside with an on-chain receipt',
  claimed: 'Refund requested',
  challenged: 'Put on hold for a check',
  approved: 'Refund approved',
  refunded: 'Sent back',
  credit_requested: 'Sender asked to use it here',
  credited: 'Credited',
}
