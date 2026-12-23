'use client'

import Link from 'next/link'
import { useState } from 'react'
import type { Deposit, Invoice, Overview } from '@/lib/types'
import { useSay } from '@/components/app/Announcer'
import { CopyButton } from '@/components/app/CopyButton'
import { PillButton } from '@/components/kit/PillButton'
import { call, message } from './api'
import { Field } from './Field'
import { ExplorerLink } from '@/components/app/Explorer'
import { day, toUnits } from '@/components/app/format'
import { amountProblem, decimal, money } from './format'
import { InvoicePill } from './InvoicePill'
import { ShortId } from '@/components/app/ShortId'
import { QrCode } from './QrCode'
import { useLive } from './useLive'
import s from './public.module.css'

export function PayScreen({ id }: { id: string }) {
  const live = useLive<Invoice>(`/api/invoices/${encodeURIComponent(id)}`, 3000)
  const overview = useLive<Overview>('/api/overview', 30000)
  const v = live.data
  useSay(live.missing ? 'We can’t find this invoice.' : (v && live.error) || '')

  if (live.missing) {
    return (
      <main id="main-content" className={`${s.main} ${s.narrow}`}>
        <h1 className={`serif ${s.title}`}>We can’t find this invoice</h1>
        <p className={s.subtitle}>There’s no invoice {id} here. Check the link, or ask whoever sent it for a new one. Don’t send any money until the link opens an invoice.</p>
      </main>
    )
  }
  if (!v) {
    return (
      <main id="main-content" className={`${s.main} ${s.narrow}`}>
        <h1 className={`serif ${s.title}`}>Invoice {id}</h1>
        <p className={s.subtitle} role="status">{live.error ? `${live.error} Trying again every few seconds.` : 'Loading the amount and address.'}</p>
      </main>
    )
  }

  const due = toUnits(v.amount) - toUnits(v.paid)
  const payable = (v.status === 'open' || v.status === 'part_paid') && due > 0n
  const extra = v.deposits.filter((d) => d.unclaimed?.reason === 'excess')
  const received = v.deposits.filter((d) => d.unclaimed?.reason !== 'excess')

  return (
    <main id="main-content" className={s.main}>
      <h1 className={`serif ${s.title}`}>{v.note || `Invoice ${v.id}`}</h1>
      {v.note && <p className={s.subtitle}>Invoice {v.id}</p>}
      {live.error && <p className={s.note}>{live.error} Showing what we last read, and trying again.</p>}
      <div className={s.columns}>
        <section className={s.card} aria-labelledby="due-title" data-focus-home>
          <div className={s.amountRow}>
            <div>
              <h2 id="due-title" className={s.previewLabel}>{payable ? 'Amount due' : 'Invoice amount'}</h2>
              <p className={`serif ${s.amount}`}>{money(payable ? decimal(due) : v.amount, v.token)}</p>
            </div>
            <InvoicePill status={v.status} />
          </div>
          <p role="status" className={s.lead}>
            {v.status === 'open' && 'Waiting for your payment. This page updates when it arrives.'}
            {v.status === 'part_paid' && `${money(v.paid, v.token)} of ${money(v.amount, v.token)} has arrived. Send the rest to the same address.`}
            {v.status === 'paid' && 'Paid in full. Nothing more to send.'}
            {v.status === 'overpaid' && `Paid in full, and ${money(v.excess, v.token)} extra arrived. The extra can go back to its sender.`}
            {v.status === 'cancelled' && 'This invoice was cancelled. Please don’t send anything to it.'}
          </p>
          {payable && (
            <div className={s.payTo}>
              <QrCode text={v.payTo} label={`QR code of the payment address for invoice ${v.id}`} />
              <div className={s.payToText}>
                <h3 className={s.previewLabel}>Send {v.token} on Stellar testnet to</h3>
                <div className={s.address}>
                  <code>{v.payTo}</code>
                  <CopyButton value={v.payTo} label="Copy the payment address" />
                </div>
                <p className={s.hint}>The invoice number is built into the address, so you don’t need a memo.</p>
              </div>
            </div>
          )}
          {payable && overview.data?.demo && <DemoPay key={v.paid} invoice={v} due={due} refresh={live.refresh} />}
        </section>
        <div className={s.stack}>
          <section className={s.card} aria-labelledby="received-title">
            <h2 id="received-title" className={s.cardTitle}>Payments received</h2>
            {received.length === 0
              ? <p className={s.lead}>None yet. Each payment shows up here with its transaction.</p>
              : <ul role="list" className={s.payments}>{received.map((d) => <Received key={d.id} deposit={d} invoice={v} />)}</ul>}
          </section>
          {extra.length > 0 && (
            <section className={s.card} aria-labelledby="extra-title">
              <h2 id="extra-title" className={s.cardTitle}>Extra money</h2>
              <ul role="list" className={s.payments}>
                {extra.map((d) => (
                  <li key={d.id}>
                    <div className={s.pickMain}>
                      <strong>{money(d.amount, d.token)}</strong>
                      <span className={s.hint}>{d.state === 'refunded' ? 'Returned to its sender' : d.state === 'credited' ? 'Used for another number' : d.state === 'parked' ? 'Held for its sender' : 'Refund in progress'}</span>
                    </div>
                    <Link className={s.textLink} href={`/claim/${d.id}`}>{d.state === 'parked' ? 'Get it back' : 'Follow it'}<span className="visually-hidden">: {money(d.amount, d.token)}</span></Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </main>
  )
}

function Received({ deposit: d, invoice: v }: { deposit: Deposit; invoice: Invoice }) {
  const credited = d.state === 'credited' || d.unclaimed?.creditTo === v.id
  const held = d.unclaimed && !credited
  return (
    <li>
      <div className={s.pickMain}>
        <strong>{money(d.amount, d.token)}</strong>
        <span className={s.hint} suppressHydrationWarning>
          From <ShortId value={d.sender} />, {day(d.arrivedAt)}{credited && '. Sent without this number, then added by its sender'}{held && '. Not counted toward this invoice'}
        </span>
      </div>
      {held
        ? <Link className={s.textLink} href={`/claim/${d.id}`}>See why<span className="visually-hidden"> {money(d.amount, d.token)} was not counted</span></Link>
        : <ExplorerLink tx={d.originalTx}>View<span className="visually-hidden"> the transaction for {money(d.amount, d.token)}</span></ExplorerLink>}
    </li>
  )
}

function DemoPay({ invoice: v, due, refresh }: { invoice: Invoice; due: bigint; refresh: () => void }) {
  const [amount, setAmount] = useState(decimal(due))
  const [bad, setBad] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pay = async (e: React.FormEvent) => {
    e.preventDefault()
    const problem = amountProblem(amount.trim())
    setBad(problem)
    setError(null)
    if (problem) {
      document.getElementById('demo-amount')?.focus()
      return
    }
    setBusy(true)
    try {
      await call('/api/demo/pay', { kind: 'invoice', invoice: v.id, amount: amount.trim() })
      setSent(true)
      refresh()
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className={s.demo} onSubmit={pay} noValidate>
      <h3 className={s.cardTitle}>Try it without a wallet</h3>
      <Field id="demo-amount" label={`Amount in ${v.token}`} aria-required hint="Send less or more to see how that’s handled." inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} error={bad} />
      <div className={s.buttons}><PillButton type="submit" busy={busy}>{busy ? 'Paying' : 'Pay from the demo account'}</PillButton></div>
      <p role="status" className={s.sentNote}>{busy ? 'Sending a test payment. This takes a few seconds.' : sent ? 'Sent. It shows up here once the network confirms it.' : ''}</p>
      <p role="alert" className={s.error}>{error}</p>
    </form>
  )
}
