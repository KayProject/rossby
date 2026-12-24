'use client'

import { useEffect, useState } from 'react'
import type { ActionRequest, Deposit, Overview } from '@/lib/types'
import { useSay } from '@/components/app/Announcer'
import { ShortId } from '@/components/app/ShortId'
import { Spoken } from '@/components/app/Spoken'
import { StatePill } from '@/components/app/StatePill'
import { findHash } from './api'
import { Field } from './Field'
import { FindPayment } from './FindPayment'
import { shortId } from '@/components/app/format'
import { money } from './format'
import { MismatchNotice, PaymentFacts } from './PaymentFacts'
import { RefundTrack } from './RefundTrack'
import { SignAction } from './SignAction'
import type { SignWith } from './signer'
import { story } from './states'
import { addressWithNumber, isAccount, isCustomerNumber } from './strkey'
import { useLive, useNow } from './useLive'
import s from './public.module.css'

export function CustodianScreen({ payment }: { payment?: string }) {
  const [hash, setHash] = useState(payment ? findHash(payment) : null)
  const overview = useLive<Overview>('/api/overview', 30000)
  const demo = overview.data?.demo ?? false
  const find = (next: string) => {
    setHash(next)
    window.history.replaceState(null, '', `/custodian?payment=${next}`)
  }
  return (
    <main id="main-content" className={s.main}>
      <h1 className={`serif ${s.title}`}>Return a customer’s payment</h1>
      <p className={s.subtitle}>
        For exchanges and wallets that send for many customers from one account. Find the payment, enter your customer’s
        number, and the refund goes straight to them.
      </p>
      <div className={s.columns}>
        <div className={s.stack}>
          <section className={s.card} aria-labelledby="find-title">
            <h2 id="find-title" className={s.cardTitle}>Find the payment</h2>
            <FindPayment onFind={find} initial={hash ?? ''} verb="Find the payment" />
          </section>
          {hash && <Found key={hash} hash={hash} demo={demo} overview={overview.data} />}
        </div>
        <Register demo={demo} />
      </div>
    </main>
  )
}

function Found({ hash, demo, overview }: { hash: string; demo: boolean; overview?: Overview }) {
  const found = useLive<{ deposits: Deposit[] }>(`/api/deposits/${hash}`, 3000)
  const [picked, setPicked] = useState<string | null>(null)
  const all = found.data?.deposits ?? []
  const d = all.length === 1 ? all[0] : all.find((x) => x.id === picked)

  const missing = found.missing || (!!found.data && all.length === 0)
  useSay(missing ? 'We haven’t received a payment with that hash.' : d ? `${money(d.amount, d.token)}. ${story(d, null).title}.` : all.length ? `This transaction has ${all.length} payments. Choose one.` : '')
  useSay(found.error ?? '')

  if (missing) {
    return (
      <section className={s.card}>
        <p>We haven’t received a payment with that hash. Check that it was sent on Stellar testnet. If it’s new, it appears here in a few seconds.</p>
      </section>
    )
  }
  if (!found.data) {
    return <section className={s.card}><p>{found.error ? `${found.error} Trying again.` : 'Looking for the payment.'}</p></section>
  }
  return (
    <>
      {all.length > 1 && (
        <section className={s.card}>
          <fieldset className={s.options}>
            <legend>This transaction has {all.length} payments. Which one?</legend>
            {all.map((x) => (
              <label key={x.id} className={s.option}>
                <input type="radio" name="deposit" checked={picked === x.id} onChange={() => setPicked(x.id)} />
                <span className={s.pickMain}><strong>{money(x.amount, x.token)}</strong><span className={s.hint}>From {shortId(x.sender)}</span></span>
                <StatePill state={x.state} />
              </label>
            ))}
          </fieldset>
        </section>
      )}
      {d && <Vouch key={d.id} deposit={d} demo={demo && !d.locked} overview={overview} refresh={found.refresh} />}
    </>
  )
}

function Vouch({ deposit: d, demo, overview, refresh }: { deposit: Deposit; demo: boolean; overview?: Overview; refresh: () => void }) {
  const [number, setNumber] = useState('')
  const [error, setError] = useState<string | null>(null)
  const now = useNow(d.state === 'claimed' || d.state === 'challenged')
  const [mismatch, setMismatch] = useState(false)
  const u = d.unclaimed
  const told = story(d, now)
  const id = number.trim()
  const preview = id ? addressWithNumber(d.sender, id) : null

  // Waits for a pause in typing, and leaves the long address to be read where it is.
  useSay(usePause(!id ? '' : preview ? 'The refund address is ready below.' : 'That number can’t be used in an address.'))

  const prepare = (): ActionRequest | null => {
    const bad = !id ? 'Enter the customer’s number.' : !isCustomerNumber(id) ? 'Use digits only. This has to be the number your system uses for the customer.' : null
    setError(bad)
    if (!bad) return { action: 'vouch', deposit: d.id, customerId: BigInt(id).toString() }
    document.getElementById('customer-number')?.focus()
    return null
  }

  return (
    <>
      {mismatch && <MismatchNotice />}
      <section className={s.card} aria-labelledby="return-title" data-focus-home>
        <div className={s.amountRow}>
          <h2 id="return-title" className={`serif ${s.amount}`}>{money(d.amount, d.token)}</h2>
          <StatePill state={d.state} />
        </div>
        {u?.can.vouch ? (
          <form className={s.step} noValidate onSubmit={(e) => e.preventDefault()}>
            <p>Sent by <ShortId value={d.sender} /> and still here. Enter the number of the customer who made this payment.</p>
            <Field
              id="customer-number"
              label="Customer number at your exchange"
              aria-required
              hint="The number you put on this customer’s own deposits."
              inputMode="numeric"
              value={number}
              onChange={(e) => setNumber(e.target.value)}
              error={error}
            />
            <div>
              <p className={s.previewLabel}>The refund goes to</p>
              <div className={s.address}>
                {preview
                  ? <code>{preview}</code>
                  : <span className={s.hint}>{id ? 'That number can’t be used in an address.' : 'The full address appears here once you enter a number.'}</span>}
              </div>
              <p className={s.hint}>This is your sending account with the customer’s number built in, so it credits like their usual deposit.</p>
            </div>
            <SignAction prepare={prepare} verb="Confirm customer" demo={demo} onSent={refresh} />
            <p className={s.hint}>Sign with the confirming key registered for <ShortId value={d.sender} />.</p>
          </form>
        ) : (
          <div className={s.step}>
            <p>
              {d.state === 'refunded' ? <><strong>The refund was sent.</strong> It went to {u?.refundTo ? 'the customer’s own address' : 'the account that paid'}.</>
                : d.state === 'parked' && !u?.needsId ? 'This payment didn’t come from a listed exchange, so its sender can claim it directly.'
                : <><strong>{told.title}.</strong> <Spoken seen={told.body} heard={story(d, now, true).body} /></>}
            </p>
            {u?.refundTo && <div><p className={s.previewLabel}>{d.state === 'refunded' ? 'The refund went to' : 'The refund goes to'}</p><div className={s.address}><code>{u.refundTo}</code></div></div>}
            {(u?.can.settle || u?.can.expire) && (
              <SignAction prepare={() => ({ action: u.can.settle ? 'settle' : 'expire', deposit: d.id })} verb="Send the refund now" demo={demo} onSent={refresh} />
            )}
          </div>
        )}
      </section>
      <RefundTrack deposit={d} />
      <PaymentFacts deposit={d} overview={overview} onMismatch={setMismatch} />
    </>
  )
}

function usePause(text: string, ms = 800): string {
  const [settled, setSettled] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setSettled(text), ms)
    return () => clearTimeout(timer)
  }, [text, ms])
  return settled
}

function Register({ demo }: { demo: boolean }) {
  const [key, setKey] = useState('')
  const [error, setError] = useState<string | null>(null)
  const prepare = (using: SignWith): ActionRequest | null => {
    setError(null)
    if (using === 'demo') return { action: 'register_custodian' }
    const voucher = key.trim()
    const bad = !voucher ? 'Enter the key’s public address.' : !isAccount(voucher) ? 'That isn’t a complete account address. It starts with G and has 56 characters.' : null
    setError(bad)
    if (!bad) return { action: 'register_custodian', voucher }
    document.getElementById('voucher-key')?.focus()
    return null
  }
  return (
    <section className={s.card} aria-labelledby="register-title">
      <h2 id="register-title" className={s.cardTitle}>First time here?</h2>
      <form className={s.step} noValidate onSubmit={(e) => e.preventDefault()}>
        <p>
          Register a separate key for confirming customers. Your sending account signs once, and after that the
          confirming key handles refunds, so your main key can stay offline.
        </p>
        <Field
          id="voucher-key"
          label="Confirming key"
          aria-required={!demo}
          hint="Its public address, starting with G."
          value={key}
          onChange={(e) => setKey(e.target.value)}
          error={error}
          code
        />
        <SignAction prepare={prepare} verb="Register key" demo={demo} sent="Sent. The key can confirm customers once the network confirms it." />
        <p className={s.hint}>Sign with the account your payments are sent from.{demo && ' The demo account registers its own confirming key, so you can leave the field empty.'}</p>
      </form>
    </section>
  )
}
