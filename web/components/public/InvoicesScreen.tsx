'use client'

import Link from 'next/link'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Invoice, Overview } from '@/lib/types'
import { useNews, useSay } from '@/components/app/Announcer'
import { PillButton } from '@/components/kit/PillButton'
import { SelectMenu } from '@/components/kit/SelectMenu'
import { call, message } from './api'
import { Field } from './Field'
import { day, toUnits } from '@/components/app/format'
import { amountProblem, money } from './format'
import { InvoicePill, invoiceWords } from './InvoicePill'
import { ConnectWallet, useConnect } from './ConnectWallet'
import { OTHER_NETWORK } from './phone'
import { useLive } from './useLive'
import { useAccount, useWallet } from './wallet'
import s from './public.module.css'

// On a shared site, this browser keeps the keys that cancel the invoices it created.
const KEYS = 'rossby-invoices'
function savedKeys(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(KEYS) ?? '{}')
  } catch {
    return {}
  }
}
function saveKey(id: string, key: string) {
  try {
    localStorage.setItem(KEYS, JSON.stringify({ ...savedKeys(), [id]: key }))
  } catch {}
}

export function InvoicesScreen() {
  const account = useAccount()
  // A new account starts from an empty screen.
  return <Screen key={account} account={account} />
}

function Connect() {
  const wallet = useWallet()
  const [error, setError] = useState<string | null>(null)
  const connecting = useConnect('Wallet connected.', setError)
  return (
    <section className={s.card} aria-labelledby="connect-title">
      <h2 id="connect-title" className={s.cardTitle}>Your invoices</h2>
      <p className={s.lead} role="status">{wallet.address ? OTHER_NETWORK : 'Connect your wallet to create invoices and see the ones you made.'}</p>
      {!wallet.address && <div className={s.walletRow}><ConnectWallet {...connecting} /></div>}
      <p role="alert" className={s.error}>{wallet.address ? '' : error}</p>
    </section>
  )
}

function Screen({ account }: { account: string | null }) {
  const overview = useLive<Overview>('/api/overview', 30000)
  // On a shared site the list waits for a wallet, and holds only what it made.
  const shared = overview.data?.shared
  const list = useLive<{ invoices: Invoice[] }>(shared === undefined ? null : !shared ? '/api/invoices' : account && `/api/invoices?wallet=${account}`, 4000)
  useNews(useMemo(() => list.data?.invoices.map((v) => ({ id: v.id, name: `Invoice ${v.id}`, word: invoiceWords[v.status] })), [list.data]), false)
  useSay(list.error ?? '')
  // Read again whenever the list changes, which includes a new invoice.
  const keys = useMemo(() => (list.data ? savedKeys() : {}), [list.data])
  if (shared !== false && !account) {
    return (
      <main id="main-content" className={`${s.main} ${s.narrow}`}>
        <h1 className={`serif ${s.title}`}>Invoices</h1>
        <Connect />
      </main>
    )
  }
  return (
    <main id="main-content" className={s.main}>
      <h1 className={`serif ${s.title}`}>Invoices</h1>
      <div className={s.columnsForm}>
        <Create account={account} shared={!!overview.data?.shared} tokens={overview.data?.tokens.map((t) => t.code) ?? []} failed={!!overview.error && !overview.data} onCreated={list.refresh} />
        <section className={s.card} aria-labelledby="list-title">
          <h2 id="list-title" className={s.cardTitle}>Your invoices</h2>
          {list.error && <p className={s.note}>{list.error} Retrying.</p>}
          {list.loading && <p className={s.hint}>Loading invoices.</p>}
          {list.data?.invoices.length === 0 && <p className={s.lead}>No invoices yet.</p>}
          {!!list.data?.invoices.length && (
            <ul role="list" className={s.invoices}>
              {list.data.invoices.map((v) => <Row key={v.id} invoice={v} cancelKey={keys[v.id]} mine={overview.data?.shared === false || !!keys[v.id]} refresh={list.refresh} />)}
            </ul>
          )}
        </section>
      </div>
    </main>
  )
}

function Create({ account, shared, tokens, failed, onCreated }: { account: string | null; shared: boolean; tokens: string[]; failed: boolean; onCreated: () => void }) {
  const [amount, setAmount] = useState('')
  const [picked, setPicked] = useState('')
  const [note, setNote] = useState('')
  const [bad, setBad] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [made, setMade] = useState<Invoice | null>(null)
  const token = picked || (tokens[0] ?? '')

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
      const v = await call<Invoice>('/api/invoices', { amount: amount.trim(), token, note: note.trim(), ...(shared && account && { wallet: account }) })
      if (v.cancelKey) saveKey(v.id, v.cancelKey)
      setMade(v)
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
        <Field id="invoice-amount" label="Amount" aria-required inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} error={bad} />
        <div className={s.field}>
          <label htmlFor="invoice-token">Token</label>
          <SelectMenu id="invoice-token" label="Token" value={token} onChange={setPicked} options={tokens.map((t) => ({ value: t, label: t }))} placeholder={failed ? 'Not available' : 'Loading'} describedBy={failed ? 'invoice-token-note' : undefined} />
          {failed && <p id="invoice-token-note" className={s.hint}>Couldn’t load the tokens. Retrying.</p>}
        </div>
        {!shared && <Field id="invoice-note" label="Note (optional)" hint="Shown on the payment page." maxLength={80} value={note} onChange={(e) => setNote(e.target.value)} />}
        <div className={s.buttons}><PillButton type="submit" disabled={!token} busy={busy}>{busy ? 'Creating' : 'Create invoice'}</PillButton></div>
        <p role="status" className={s.sentNote}>
          {busy ? 'This takes a few seconds.' : ''}
          {made && <>Invoice {made.id} is ready. <Link className={s.link} href={`/pay/${made.id}`}>Open its payment page</Link></>}
        </p>
        <p role="alert" className={s.error}>{error}</p>
      </form>
    </section>
  )
}

function Row({ invoice: v, cancelKey, mine, refresh }: { invoice: Invoice; cancelKey?: string; mine: boolean; refresh: () => void }) {
  const [asking, setAsking] = useState(false)
  const opener = useRef<HTMLButtonElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const cancel = async () => {
    setBusy(true)
    setError(null)
    try {
      await call(`/api/invoices/${v.id}/cancel`, { key: cancelKey })
      refresh()
      setAsking(false)
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  // Closing the question puts focus back on the button that asked it.
  const asked = useRef(false)
  useEffect(() => {
    if (asked.current && !asking) opener.current?.focus()
    asked.current = asking
  }, [asking])

  return (
    <li data-focus-home="link">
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
        {v.status === 'open' && mine && !asking && (
          <button ref={opener} type="button" className={s.textButton} onClick={() => setAsking(true)}>Cancel invoice<span className="visually-hidden"> {v.id}</span></button>
        )}
      </div>
      {asking && v.status === 'open' && (
        <div className={s.confirm} onKeyDown={(e) => e.key === 'Escape' && !busy && setAsking(false)} role="group" aria-label={`Cancel invoice ${v.id}`}>
          <p>Cancel this invoice? It can’t be reopened. Later payments are held for their sender.</p>
          <div className={s.buttons}>
            <PillButton chip={false} onClick={cancel} busy={busy}>{busy ? 'Cancelling' : 'Cancel invoice'}</PillButton>
            <PillButton chip={false} variant="ghost" onClick={() => setAsking(false)} busy={busy} autoFocus>Keep it</PillButton>
          </div>
        </div>
      )}
      <p role="alert" className={s.error}>{error}</p>
    </li>
  )
}
