'use client'

import { useState } from 'react'
import type { ActionRequest, Deposit } from '@/lib/types'
import { CopyButton } from '@/components/app/CopyButton'
import { PillLink } from '@/components/kit/PillButton'
import { ShortId } from '@/components/app/ShortId'
import { Field } from './Field'
import { SignAction } from './SignAction'
import { isCustomerNumber } from './strkey'
import s from './public.module.css'

type Choice = 'refund' | 'credit'
type Props = { deposit: Deposit; demo: boolean; onSent: () => void }

/** The one thing to do now, or nothing when there is only waiting. */
export function NextStep({ deposit: d, demo, onSent }: Props) {
  const u = d.unclaimed
  if (!u) return null
  const act = (action: ActionRequest['action']) => () => ({ action, deposit: d.id })

  if (u.can.settle || u.can.expire) {
    const action = u.can.settle ? 'settle' : 'expire'
    return (
      <div className={s.step}>
        <p>Any account can send this step, and the money only goes {u.refundTo ? 'to your account at the exchange' : 'to the account that paid'}.</p>
        <SignAction key={action} prepare={act(action)} verb="Send the refund now" demo={demo} onSent={onSent} />
      </div>
    )
  }
  if (d.state !== 'parked') return null
  if (u.creditTo && !d.error) {
    return (
      <details className={s.more}>
        <summary>Change this request</summary>
        <Choose deposit={d} demo={demo} onSent={onSent} />
      </details>
    )
  }
  return <Choose deposit={d} demo={demo} onSent={onSent} />
}

function Choose({ deposit: d, demo, onSent }: Props) {
  const u = d.unclaimed!
  const [choice, setChoice] = useState<Choice>(u.creditTo ? 'credit' : 'refund')
  const canRefund = u.can.claim || u.needsId
  if (!u.can.credit) return canRefund ? <Refund deposit={d} demo={demo} onSent={onSent} /> : null

  const option = (value: Choice, title: string, note: string) => (
    <label className={s.option}>
      <input type="radio" name={`choice-${d.id}`} value={value} checked={choice === value} onChange={() => setChoice(value)} />
      <span><strong>{title}</strong><span className={s.hint}>{note}</span></span>
    </label>
  )
  return (
    <div className={s.step}>
      <fieldset className={s.options}>
        <legend>What should happen to it?</legend>
        {option('refund', 'Send it back', u.needsId ? 'To your account at the exchange it came from.' : 'To the account that sent it.')}
        {option('credit', 'Use it for my account or invoice', 'It counts as if you had sent it with the right number.')}
      </fieldset>
      {choice === 'refund'
        ? <Refund deposit={d} demo={demo} onSent={onSent} />
        : <Credit deposit={d} demo={demo} onSent={onSent} />}
    </div>
  )
}

function Refund({ deposit: d, demo, onSent }: Props) {
  const u = d.unclaimed!
  if (u.needsId) {
    const path = `/custodian?payment=${d.originalTx}`
    const link = typeof window === 'undefined' ? path : new URL(path, window.location.origin).href
    return (
      <div className={s.step}>
        <p>
          This payment came from an exchange, which sends for many customers from one account. Your exchange needs to
          confirm which customer you are, so the refund reaches you and nobody else.
        </p>
        <p>Send this link to your exchange’s support team, with your customer number there.</p>
        <div className={s.address}>
          <code suppressHydrationWarning>{link}</code>
          <CopyButton value={link} label="Copy the link for your exchange" />
        </div>
        <div className={s.buttons}><PillLink href={path} variant="ghost">Open the exchange page</PillLink></div>
      </div>
    )
  }
  return (
    <div className={s.step}>
      <p>Sign with <ShortId value={d.sender} />, the account that sent it. The refund goes back to that same account.</p>
      <SignAction prepare={() => ({ action: 'claim', deposit: d.id })} required={d.sender} verb="Send it back" demo={demo} onSent={onSent} />
    </div>
  )
}

function Credit({ deposit: d, demo, onSent }: Props) {
  const [number, setNumber] = useState(d.unclaimed?.creditTo ?? '')
  const [error, setError] = useState<string | null>(null)
  const prepare = (): ActionRequest | null => {
    const id = number.trim()
    const bad = !id ? 'Enter your customer or invoice number.' : !isCustomerNumber(id) || BigInt(id) === 0n ? 'Use the digits of the number only.' : null
    setError(bad)
    if (!bad) return { action: 'credit', deposit: d.id, customerId: BigInt(id).toString() }
    document.getElementById('credit-number')?.focus()
    return null
  }
  return (
    <form className={s.step} noValidate onSubmit={(e) => e.preventDefault()}>
      <Field
        id="credit-number"
        label="Customer or invoice number"
        aria-required
        hint="It’s on your account page or your invoice."
        inputMode="numeric"
        value={number}
        onChange={(e) => setNumber(e.target.value)}
        error={error}
      />
      <p>
        Sign with <ShortId value={d.sender} />, the account that sent it.
        {d.unclaimed?.needsId && ' If you paid from an exchange, that account belongs to the exchange, so choose “Send it back” instead.'}
      </p>
      <SignAction prepare={prepare} required={d.sender} verb="Use my payment" demo={demo} onSent={onSent} sent="Signed and sent. We’ll match the number next." />
    </form>
  )
}
