'use client'

import Link from 'next/link'
import { useState } from 'react'
import type { Invoice, Overview } from '@/lib/types'
import { PillButton } from '@/components/kit/PillButton'
import { SelectMenu } from '@/components/kit/SelectMenu'
import { call, message } from './api'
import { Field } from './Field'
import { day, toUnits } from '@/components/app/format'
import { amountProblem, money } from './format'
import { InvoicePill } from './InvoicePill'
import { useLive } from './useLive'
import s from './public.module.css'

export function InvoicesScreen() {
  const list = useLive<{ invoices: Invoice[] }>('/api/invoices', 4000)
  const overview = useLive<Overview>('/api/overview', 30000)
  return (
    <main id="main-content" className={s.main}>
      <h1 className={`serif ${s.title}`}>Invoices</h1>
      <p className={s.subtitle}>
        Each invoice gets its own address. Whatever arrives there counts toward it, with nothing extra for your
        customer to type.
      </p>
      <div className={s.columnsForm}>
        <Create tokens={overview.data?.tokens.map((t) => t.code) ?? []} onCreated={list.refresh} />
        <section className={s.card} aria-labelledby="list-title">
          <h2 id="list-title" className={s.cardTitle}>Your invoices</h2>
          {list.error && <p className={s.note} role="status">{list.error} Trying again every few seconds.</p>}
          {list.loading && <p className={s.hint} role="status">Loading invoices.</p>}
          {list.data?.invoices.length === 0 && <p className={s.lead}>No invoices yet. Create one and it appears here with a link to share.</p>}
          {!!list.data?.invoices.length && (
            <ul className={s.invoices}>
              {list.data.invoices.map((v) => <Row key={v.id} invoice={v} refresh={list.refresh} />)}
            </ul>
          )}
        </section>
      </div>
    </main>
  )
}

function Create({ tokens, onCreated }: { tokens: string[]; onCreated: () => void }) {
  const [amount, setAmount] = useState('')
  const [picked, setPicked] = useState('')
  const [note, setNote] = useState('')
  const [bad, setBad] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [made, setMade] = useState<Invoice | null>(null)
  const token = picked || (tokens.includes('USDC') ? 'USDC' : tokens[0] ?? '')

  const create = async (e: React.FormEvent) => {
    e.preventDefault()
    const problem = amountProblem(amount.trim())
    setBad(problem)
    setMade(null)
    setError(null)
    if (problem) {
      document.getElementById('invoice-amount')?.focus()
      return
    }
    setBusy(true)
    try {
      setMade(await call<Invoice>('/api/invoices', { amount: amount.trim(), token, note: note.trim() }))
      setAmount('')
      setNote('')
      onCreated()
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className={s.card} aria-labelledby="create-title">
      <h2 id="create-title" className={s.cardTitle}>New invoice</h2>
      <form className={s.form} onSubmit={create} noValidate>
        <Field id="invoice-amount" label="Amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} error={bad} />
        <div className={s.field}>
          <label htmlFor="invoice-token">Token</label>
          <SelectMenu id="invoice-token" label="Token" value={token} onChange={setPicked} options={tokens.map((t) => ({ value: t, label: t }))} placeholder="Loading" />
        </div>
        <Field id="invoice-note" label="Note (optional)" hint="Shown on the payment page, for example an order number." maxLength={80} value={note} onChange={(e) => setNote(e.target.value)} />
        <div className={s.buttons}><PillButton type="submit" disabled={busy || !token}>{busy ? 'Creating' : 'Create invoice'}</PillButton></div>
        <p role="status" className={s.sentNote}>
          {busy ? 'Recording the invoice on the network. This takes a few seconds.' : ''}
          {made && <>Invoice {made.id} is ready. <Link className={s.link} href={`/pay/${made.id}`}>Open its payment page</Link></>}
        </p>
        <p role="alert" className={s.error}>{error}</p>
      </form>
    </section>
  )
}

function Row({ invoice: v, refresh }: { invoice: Invoice; refresh: () => void }) {
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const cancel = async () => {
    setBusy(true)
    setError(null)
    try {
      await call(`/api/invoices/${v.id}/cancel`, {})
      refresh()
      setAsking(false)
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <li>
      <div className={s.invoiceHead}>
        <div className={s.pickMain}>
          <strong>{money(v.amount, v.token)}</strong>
          <span className={s.hint}>{v.note || `Invoice ${v.id}`}</span>
        </div>
        <InvoicePill status={v.status} />
      </div>
      <p className={s.hint} suppressHydrationWarning>
        {v.note ? `Invoice ${v.id}, created` : 'Created'} {day(v.createdAt)}
        {v.status === 'part_paid' && `. ${money(v.paid, v.token)} paid so far`}
        {toUnits(v.excess) > 0n && `. ${money(v.excess, v.token)} extra arrived`}
      </p>
      <div className={s.rowActions}>
        <Link className={s.textLink} href={`/pay/${v.id}`}>Payment page<span className="visually-hidden"> for invoice {v.id}</span></Link>
        {v.status === 'open' && !asking && (
          <button type="button" className={s.textButton} onClick={() => setAsking(true)}>Cancel invoice<span className="visually-hidden"> {v.id}</span></button>
        )}
      </div>
      {asking && v.status === 'open' && (
        <div className={s.confirm} role="group" aria-label={`Cancel invoice ${v.id}`}>
          <p>Cancel this invoice? It can’t be reopened, and anything sent to it later is held for its sender.</p>
          <div className={s.buttons}>
            <PillButton chip={false} onClick={cancel} disabled={busy}>{busy ? 'Cancelling' : 'Cancel invoice'}</PillButton>
            <PillButton chip={false} variant="ghost" onClick={() => setAsking(false)} disabled={busy} autoFocus>Keep it</PillButton>
          </div>
        </div>
      )}
      <p role="alert" className={s.error}>{error}</p>
    </li>
  )
}
