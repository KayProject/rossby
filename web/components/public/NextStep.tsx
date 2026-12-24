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
type Props = { deposit: Deposit; onSent: () => void }

/** The one thing to do now, or nothing when there is only waiting. */
export function NextStep({ deposit: d, onSent }: Props) {
  const u = d.unclaimed
  if (!u) return null
  const act = (action: ActionRequest['action']) => () => ({ action, deposit: d.id })

  if (u.can.settle || u.can.expire) {
    const action = u.can.settle ? 'settle' : 'expire'
    return (
      <div className={s.step}>
        <p>Any wallet can sign. The money only goes to {u.refundTo ? 'your account at the exchange' : 'the account that paid'}.</p>
        <SignAction key={action} prepare={act(action)} verb="Send the refund now" onSent={onSent} />
      </div>
    )
  }
  if (d.state !== 'parked') return null
  if (u.creditTo && !d.error) {
    return (
      <details className={s.more}>
        <summary>Change this request</summary>
        <Choose deposit={d} onSent={onSent} />
      </details>
    )
  }
  return <Choose deposit={d} onSent={onSent} />
}

function Choose({ deposit: d, onSent }: Props) {
  const u = d.unclaimed!
  const [choice, setChoice] = useState<Choice>(u.creditTo ? 'credit' : 'refund')
  const canRefund = u.can.claim || u.needsId
  if (!u.can.credit) return canRefund ? <Refund deposit={d} onSent={onSent} /> : null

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
        {option('refund', 'Send it back', u.needsId ? 'To your account at the exchange.' : 'To the account that paid.')}
        {option('credit', 'Use it for my account or invoice', 'Give the right memo or invoice number.')}
      </fieldset>
      {choice === 'refund'
        ? <Refund deposit={d} onSent={onSent} />
        : <Credit deposit={d} onSent={onSent} />}
    </div>
  )
}

function Refund({ deposit: d, onSent }: Props) {
  const u = d.unclaimed!
  if (u.needsId) {
    const path = `/custodian?payment=${d.originalTx}`
    const link = typeof window === 'undefined' ? path : new URL(path, window.location.origin).href
    return (
      <div className={s.step}>
        <p>
          This came from an exchange, which has to confirm you’re the customer. Send its support team this link and the
          memo it gave you for deposits.
        </p>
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
      <p>Sign with <ShortId value={d.sender} />, the account that paid.</p>
      <SignAction prepare={() => ({ action: 'claim', deposit: d.id })} required={d.sender} verb="Send it back" onSent={onSent} />
    </div>
  )
}

function Credit({ deposit: d, onSent }: Props) {
  const [number, setNumber] = useState(d.unclaimed?.creditTo ?? '')
  const [error, setError] = useState<string | null>(null)
  const prepare = (): ActionRequest | null => {
    const id = number.trim()
    const bad = !id ? 'Enter your memo or invoice number.' : !isCustomerNumber(id) || BigInt(id) === 0n ? 'Use digits only.' : null
    setError(bad)
    if (!bad) return { action: 'credit', deposit: d.id, customerId: BigInt(id).toString() }
    document.getElementById('credit-number')?.focus()
    return null
  }
  return (
    <form className={s.step} noValidate onSubmit={(e) => e.preventDefault()}>
      <Field
        id="credit-number"
        label="Memo or invoice number"
        aria-required
        hint="On your account page or invoice."
        inputMode="numeric"
        value={number}
        onChange={(e) => setNumber(e.target.value)}
        error={error}
      />
      <p>
        Sign with <ShortId value={d.sender} />, the account that paid.
        {d.unclaimed?.needsId && ' If you paid from an exchange, choose “Send it back” instead.'}
      </p>
      <SignAction prepare={prepare} required={d.sender} verb="Use my payment" onSent={onSent} sent="Sent. We’ll match it next." />
    </form>
  )
}
