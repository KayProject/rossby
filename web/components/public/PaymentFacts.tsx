'use client'

import type { Deposit, Overview } from '@/lib/types'
import { day, nameOfNumber } from '@/components/app/format'
import { Notice } from '@/components/app/Notice'
import { OriginalPaymentCheck } from '@/components/app/OriginalPaymentCheck'
import { ShortId } from '@/components/app/ShortId'
import { money } from './format'
import s from './public.module.css'

export function MismatchNotice() {
  return (
    <Notice tone="problem" title="This record doesn’t match the original payment">
      Don’t sign anything until the business has explained why. What the public network shows is under the payment’s details.
    </Notice>
  )
}

// What was recorded for a payment, next to the same payment read from the public network.
export function PaymentFacts({ deposit: d, overview, onMismatch }: { deposit: Deposit; overview?: Overview; onMismatch?: (wrong: boolean) => void }) {
  return (
    <div className={s.stack}>
      <section className={s.card} aria-labelledby="facts-title">
        <h2 id="facts-title" className={s.cardTitle}>The payment</h2>
        <dl className={s.facts}>
          <div><dt>Amount</dt><dd>{money(d.amount, d.token)}</dd></div>
          <div><dt>Arrived</dt><dd suppressHydrationWarning>{day(d.arrivedAt)}</dd></div>
          <div><dt>Sent by</dt><dd><ShortId value={d.sender} copy="the sending account" /></dd></div>
          {d.namedId && <div><dt>Number on it</dt><dd>{nameOfNumber(d.namedId)}</dd></div>}
          <div><dt>Transaction</dt><dd><ShortId value={d.originalTx} copy="the transaction hash" /></dd></div>
        </dl>
      </section>
      {overview && <OriginalPaymentCheck deposit={d} overview={overview} onResult={(r) => onMismatch?.(r === 'mismatch')} />}
    </div>
  )
}
