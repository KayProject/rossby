import type { Deposit } from '@/lib/types'
import { nameOfNumber as named, reasonText, timeLeft, timeLeftWords } from '@/components/app/format'
import { money } from './format'

export type Story = {
  key: string
  title: string
  body: string
}

const left = (iso: string | null, now: number | null) => (iso && now ? Date.parse(iso) - now : null)

/** Where a payment stands, in the words its sender reads. `spoken` gives waiting times in words. */
export function story(d: Deposit, now: number | null, spoken = false): Story {
  const clock = spoken ? timeLeftWords : timeLeft
  const u = d.unclaimed
  const total = money(d.amount, d.token)

  if (d.state === 'credited' || (u?.creditTo && ['receipted', 'sweeping', 'swept'].includes(d.state))) {
    return { key: 'credited', title: 'Your payment has been used',
      body: `${total} now counts toward ${u?.creditTo ? named(u.creditTo) : 'the memo or invoice number you gave'}.${u?.creditTo && named(u.creditTo).startsWith('invoice') ? ' Any extra is listed as its own payment.' : ''}` }
  }
  if (d.state === 'seen') {
    return { key: 'seen', title: 'We can see your payment', body: `${total} has arrived. Recording it takes a few seconds.` }
  }
  if (!u || ['receipted', 'sweeping', 'swept'].includes(d.state)) {
    return { key: 'matched', title: 'Your payment reached the right place',
      body: `${total} was matched to ${d.namedId ? named(d.namedId) : 'its account'}. Nothing more to do.` }
  }
  if (d.state === 'refunded') {
    return { key: 'refunded', title: 'Your money is back',
      body: `${total} went back to ${u.refundTo ? 'your account at the exchange' : 'the account that paid'}.` }
  }
  if (u.can.settle || u.can.expire) {
    return { key: 'ready', title: 'The refund is ready to go',
      body: d.state === 'parked' ? 'Nobody claimed it in time, so it can go back to its sender now.' : `${total} can be sent now.` }
  }
  if (d.state === 'challenged') {
    const stuck = u.needsId && !u.refundTo && !u.approved
    const wait = left(u.expiresAt, now)
    return { key: 'challenged', title: 'The refund is on hold',
      body: stuck ? 'The operator is checking it. Your money stays recorded here.'
        : `The operator is checking it. The hold ends in ${wait === null ? 'a short while' : clock(wait)}, then it can be sent.` }
  }
  if (d.state === 'claimed') {
    const wait = left(u.readyAt, now)
    if (u.needsApproval && !u.approved && (wait === null || wait <= 0)) {
      return { key: 'approval', title: 'Waiting for approval', body: 'Refunds this large need the operator’s approval.' }
    }
    return { key: 'claimed', title: 'The refund is on its way',
      body: `${wait === null ? 'A short wait is running' : wait > 0 ? `It can be sent in ${clock(wait)}` : 'The wait is ending'}.${u.needsApproval && !u.approved ? ' The operator also has to approve it.' : ''}` }
  }
  if (u.creditTo) {
    return d.error
      ? { key: 'credit-refused', title: `That ${named(u.creditTo).startsWith('invoice') ? 'invoice number' : 'memo'} wasn’t recognised`, body: `We couldn’t use this payment for ${named(u.creditTo)}. Try another one, or have the money sent back.` }
      : { key: 'credit-waiting', title: 'We’re matching your payment', body: `It will count toward ${named(u.creditTo)} once that’s checked.` }
  }
  return { key: u.needsId ? 'exchange' : 'parked', title: 'We found your payment', body: reasonText(d) }
}
