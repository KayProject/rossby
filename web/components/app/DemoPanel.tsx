'use client'

import { useState } from 'react'
import { PillButton } from '@/components/kit/PillButton'
import { SelectMenu } from '@/components/kit/SelectMenu'
import type { Invoice, Overview, PayKind } from '@/lib/types'
import { postJson } from './ActionButton'
import { announce } from './Announcer'
import { ExplorerLink } from './Explorer'
import { duration, formatAmount } from './format'
import { usePoll } from './usePoll'
import styles from './operator.module.css'
import shared from './app.module.css'

const kinds: { value: PayKind; label: string; hint: string }[] = [
  { value: 'no_id', label: 'No number', hint: 'Lands in unclaimed' },
  { value: 'unknown_id', label: 'Unknown number', hint: 'Lands in unclaimed' },
  { value: 'from_exchange', label: 'From an exchange', hint: 'Exchange vouches' },
  { value: 'customer', label: 'Known customer', hint: 'Matched by itself' },
  { value: 'invoice', label: 'To an invoice', hint: 'Matched to the invoice' },
]
// Up to seven decimals, and more than zero.
const isAmount = (s: string) => /^\d{1,9}(\.\d{1,7})?$/.test(s) && /[1-9]/.test(s)

// Sends real testnet payments from the demo accounts.
export function DemoPanel({ overview, onSent }: { overview: Overview; onSent: () => void }) {
  const [kind, setKind] = useState<PayKind>('no_id')
  const [amount, setAmount] = useState('')
  const [invoice, setInvoice] = useState('')
  const [touched, setTouched] = useState(false)
  const [state, setState] = useState<{ busy?: boolean; error?: string; hash?: string | null; sent?: boolean }>({})
  const invoices = usePoll<{ invoices: Invoice[] }>(kind === 'invoice' ? '/api/invoices' : null, 10000)
  const payable = (invoices.data?.invoices ?? []).filter((i) => i.status !== 'cancelled')
  const bad = amount !== '' && !isAmount(amount)
  const noInvoice = kind === 'invoice' && !invoice

  const send = async (e: React.FormEvent) => {
    e.preventDefault()
    setTouched(true)
    if (bad || noInvoice) {
      document.getElementById(noInvoice ? 'demo-invoice' : 'demo-amount')?.focus()
      announce(!noInvoice ? 'Use a number above zero, such as 12.5.' : payable.length ? 'Choose an invoice to pay.' : 'There is no invoice to pay yet.', true)
      return
    }
    announce('Sending.')
    setState({ busy: true })
    try {
      const res = await postJson<{ hash?: string } | null>('/api/demo/pay', {
        kind,
        ...(amount && { amount }),
        ...(kind === 'invoice' && { invoice }),
      })
      setTouched(false)
      setState({ sent: true, hash: res?.hash ?? null })
      onSent()
    } catch (err) {
      setState({ error: (err as Error).message })
    }
  }

  return (
    <section className={shared.card} aria-labelledby="demo-title">
      <h2 id="demo-title" className={shared.cardTitle}>
        Send a test payment
      </h2>
      <p className={shared.cardLead}>
        Real payments on Stellar testnet, from demo accounts. Demo settings: refunds wait {duration(overview.window)}, and unclaimed
        money can go back after {duration(overview.expiry)}. The usual settings are 24 hours and 30 days.
        {overview.shared && ' Everyone who opens this demo sees the same lists. You can approve or hold the payments you started.'}
      </p>
      <form className={styles.form} onSubmit={send} noValidate>
        <div className={styles.field}>
          <label htmlFor="demo-kind">Kind of payment</label>
          <SelectMenu id="demo-kind" label="Kind of payment" value={kind} options={kinds} onChange={(v) => { setKind(v as PayKind); setTouched(false); setState({}) }} />
        </div>
        {kind === 'invoice' && (
          <div className={styles.field}>
            <label htmlFor="demo-invoice">Invoice</label>
            {payable.length ? (
              <SelectMenu
                id="demo-invoice"
                label="Invoice"
                placeholder="Choose an invoice"
                value={invoice}
                options={payable.map((i) => ({ value: i.id, label: i.note || i.id, hint: `${formatAmount(i.amount)} ${i.token}` }))}
                onChange={setInvoice}
                describedBy={touched && noInvoice ? 'demo-invoice-error' : undefined}
              />
            ) : (
              <p className={styles.fieldNote}>
                {invoices.loading ? 'Loading invoices' : (invoices.error ?? 'There are no invoices yet. Create one on the Invoices screen.')}
              </p>
            )}
            {touched && noInvoice && payable.length > 0 && <p id="demo-invoice-error" className={styles.fieldError}>Choose an invoice to pay.</p>}
          </div>
        )}
        <div className={styles.field}>
          <label htmlFor="demo-amount">Amount, if you want to set it</label>
          <input
            id="demo-amount"
            className={styles.input}
            inputMode="decimal"
            autoComplete="off"
            placeholder="Usual amount"
            value={amount}
            onChange={(e) => setAmount(e.target.value.trim())}
            aria-invalid={bad}
            aria-describedby={bad ? 'demo-amount-error' : undefined}
          />
          {bad && (
            <p id="demo-amount-error" className={styles.fieldError}>
              Use a number above zero, such as 12.5.
            </p>
          )}
        </div>
        <PillButton type="submit" disabled={overview.paused} busy={state.busy}>
          {state.busy ? 'Sending' : 'Send payment'}
        </PillButton>
      </form>
      <div role="status" className={styles.sent}>
        {state.sent && (
          <>
            <span>Sent. It shows up in the lists within a few seconds.</span>
            {state.hash && <ExplorerLink tx={state.hash}>See the payment</ExplorerLink>}
          </>
        )}
      </div>
      {state.error && (
        <p role="alert" className={`${styles.sent} ${styles.fieldError}`}>
          {state.error}
        </p>
      )}
    </section>
  )
}
