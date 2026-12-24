'use client'

import Link from 'next/link'
import { useEffect, useId, useState } from 'react'
import type { Overview } from '@/lib/types'
import { announce } from '@/components/app/Announcer'
import { CopyButton } from '@/components/app/CopyButton'
import { ShortId } from '@/components/app/ShortId'
import { formatAmount, toUnits } from '@/components/app/format'
import { PillButton } from '@/components/kit/PillButton'
import { SelectMenu } from '@/components/kit/SelectMenu'
import { message } from './api'
import { ConnectWallet, useConnect } from './ConnectWallet'
import { Field } from './Field'
import { amountProblem, money } from './format'
import { PhoneAsk } from './PhoneLink'
import { pay } from './signer'
import { isCustomerNumber } from './strkey'
import { fundWallet, useWallet } from './wallet'
import s from './public.module.css'

// Left in the account for the network's minimum balance and fees.
const KEEP = toUnits('2')

type Props = {
  overview: Overview
  /** Pays this invoice. Without it, the person chooses the token and number. */
  invoice?: { id: string; token: string; due: string }
  onSent?: () => void
}

/** A payment from the person's own wallet. */
export function MakePayment({ overview, invoice, onSent }: Props) {
  const wallet = useWallet()
  const id = useId()
  const [amount, setAmount] = useState(invoice?.due ?? '')
  const [picked, setPicked] = useState('')
  const [number, setNumber] = useState('')
  const [bad, setBad] = useState<{ amount?: string | null; number?: string | null }>({})
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const connecting = useConnect('Wallet connected. Next: enter an amount.', setError)
  useEffect(() => setError(null), [wallet.address, wallet.testnet])

  const ready = !!wallet.address && wallet.testnet
  const phone = wallet.via === 'phone'
  const empty = ready && wallet.xlm !== null && Number(wallet.xlm) === 0
  const held = (code: string) => {
    const issuer = overview.tokens.find((t) => t.code === code)?.issuer
    return issuer ? wallet.tokens[`${code}:${issuer}`] : wallet.xlm
  }
  const usable = overview.tokens.filter((t) => !t.issuer || Number(held(t.code)) > 0).map((t) => t.code)
  const token = invoice?.token ?? (usable.includes(picked) ? picked : 'XLM')
  const lacks = ready && wallet.xlm !== null && !usable.includes(token)

  const send = async (e: React.FormEvent) => {
    e.preventDefault()
    const value = amount.trim()
    const to = number.trim()
    const most = held(token)
    const problem = amountProblem(value) ?? (most != null && toUnits(value) > toUnits(most) - (token === 'XLM' ? KEEP : 0n)
      ? `This wallet has ${money(most, token)}.${token === 'XLM' ? ' Leave 2 XLM for network fees.' : ''}` : null)
    const wrong = to && (!isCustomerNumber(to) || BigInt(to) === 0n) ? 'Use the digits of the number only, or leave it empty.' : null
    setBad({ amount: problem, number: wrong })
    setError(null)
    setSent(null)
    if (problem || wrong) {
      document.getElementById(`${id}-${problem ? 'amount' : 'number'}`)?.focus()
      return
    }
    setBusy(true)
    announce(phone ? 'Waiting for Varial on your phone.' : 'Waiting for Varial.')
    try {
      const n = invoice?.id ?? (to ? BigInt(to).toString() : undefined)
      setSent(await pay({ token, amount: value, ...(n && { number: n }) }))
      onSent?.()
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={s.pay}>
      {!ready && (wallet.address
        ? <p className={s.lead} role="status">Varial is on another network. In Varial, open Settings, then Network, and choose Testnet.</p>
        : <>
            <p>{invoice ? 'Pay this invoice from your own wallet.' : 'Connect Varial, enter an amount and sign.'}</p>
            <ConnectWallet {...connecting} />
          </>)}
      {ready && (
        <p>Paying from <ShortId value={wallet.address!} />{wallet.xlm !== null && !empty && `, with ${formatAmount(wallet.xlm)} test XLM`}</p>
      )}
      {empty && <GetXlm />}
      {lacks && !empty && (
        <p className={s.hint}>This wallet has no {token} from this site’s test issuer, so it can’t pay this invoice. To pay from here, open an invoice in XLM.</p>
      )}
      {ready && !empty && !lacks && (
        <form className={s.form} onSubmit={send} noValidate>
          <Field id={`${id}-amount`} label={usable.length > 1 && !invoice ? 'Amount' : `Amount in ${token}`} aria-required hint={invoice ? 'You can send less, or more. Anything extra is held for you to take back.' : undefined} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} error={bad.amount} />
          {!invoice && usable.length > 1 && (
            <div className={s.field}>
              <label htmlFor={`${id}-token`}>Token</label>
              <SelectMenu id={`${id}-token`} label="Token" value={token} onChange={setPicked} options={usable.map((t) => ({ value: t, label: t }))} />
            </div>
          )}
          {!invoice && <Field id={`${id}-number`} label="Customer or invoice number (optional)" hint="Leave it empty to send a payment nobody can match, then get it back." inputMode="numeric" value={number} onChange={(e) => setNumber(e.target.value)} error={bad.number} />}
          <div className={s.buttons}><PillButton type="submit" disabled={overview.paused} busy={busy}>{busy ? (phone ? 'Waiting for your phone' : 'Waiting for Varial') : invoice ? 'Pay invoice' : 'Pay'}</PillButton></div>
          {busy && phone && <PhoneAsk />}
        </form>
      )}
      <p role="status" className={s.sentNote}>
        {sent && <>Sent. It shows up here within a minute. <Link className={s.link} href={`/claim/${sent}`}>Follow this payment</Link></>}
      </p>
      <p role="alert" className={s.error}>{error}</p>
    </div>
  )
}

/** Fills an empty testnet account. */
export function GetXlm() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const fund = async () => {
    setBusy(true)
    setError(null)
    try {
      await fundWallet()
      announce('Test XLM added.')
    } catch (e) {
      setError(message(e))
      setBusy(false)
    }
  }
  return (
    <div className={s.walletRow}>
      <PillButton onClick={fund} busy={busy}>{busy ? 'Adding test XLM' : 'Get free test XLM'}</PillButton>
      <p className={s.hint}>This account is empty. Test XLM is free, only works on testnet and has no value.</p>
      <p role="alert" className={s.error}>{error}</p>
    </div>
  )
}

/** The address to copy, for paying from the wallet itself. */
export function PayFromWallet({ intake }: { intake: string }) {
  return (
    <>
      <p>To pay from the wallet itself, send a few XLM to this address on testnet. Leave the memo empty, or use a customer or invoice number as the memo.</p>
      <div className={s.address}>
        <code>{intake}</code>
        <CopyButton value={intake} label="Copy the payment address" />
      </div>
    </>
  )
}
