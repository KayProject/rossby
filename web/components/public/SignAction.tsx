'use client'

import { useEffect, useRef, useState } from 'react'
import type { ActionRequest } from '@/lib/types'
import { announce } from '@/components/app/Announcer'
import { PillButton } from '@/components/kit/PillButton'
import { message } from './api'
import { sign, type SignWith } from './signer'
import { shortId } from '@/components/app/format'
import { connectWallet, useWallet } from './wallet'
import s from './public.module.css'

// The two ways to sign one action. Inside a form, Enter presses the first. `prepare` returns the request, or null when the form still needs fixing.
export function SignAction({ prepare, required, verb, demo, onSent, sent = 'Signed and sent. This page updates when the network confirms it.' }: {
  prepare: (using: SignWith) => ActionRequest | null
  /** The only account that may sign. Leave out when any account can. */
  required?: string
  /** What signing does, for example "Send it back". */
  verb: string
  demo: boolean
  onSent?: () => void
  sent?: string
}) {
  const [busy, setBusy] = useState<SignWith | null>(null)
  const [done, setDone] = useState(false)
  const [resting, setResting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  const wallet = useWallet()
  const ready = !!wallet.address && wallet.testnet
  const other = ready && required && wallet.address !== required
  const contractSender = required?.startsWith('C') ?? false
  const run = async (using: SignWith) => {
    const request = prepare(using)
    if (!request) return
    setBusy(using)
    if (using === 'wallet') announce('Waiting for Varial.')
    setDone(false)
    setError(null)
    try {
      await sign(request, using, required)
      setDone(true)
      setResting(true)
      onSent?.()
      timer.current = setTimeout(() => setResting(false), 15000)
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(null)
    }
  }
  const connect = async () => {
    setBusy('wallet')
    setError(null)
    announce('Waiting for Varial.')
    try {
      await connectWallet()
      announce(`Wallet connected. Next: ${verb}.`)
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(null)
    }
  }
  // A change in the wallet settles whatever went wrong before it.
  useEffect(() => setError(null), [wallet.address, wallet.testnet])
  const off = busy !== null || resting

  return (
    <div className={s.sign}>
      <div className={s.buttons}>
        {!contractSender && (
          <PillButton type="submit" onClick={ready ? () => run('wallet') : connect} busy={off}>
            {busy === 'wallet' ? 'Waiting for Varial' : ready ? verb : 'Connect wallet'}
          </PillButton>
        )}
        {demo && !contractSender && (
          <PillButton variant="ghost" chip={false} onClick={() => run('demo')} busy={off}>
            {busy === 'demo' ? 'Signing' : 'Use the demo account'}
          </PillButton>
        )}
      </div>
      <p className={s.hint}>
        {contractSender
          ? 'This payment came from a smart wallet, which Varial can’t sign for. Sign with the app that manages that wallet.'
          : `${other ? `Varial is showing ${shortId(wallet.address!)}. Switch it to ${shortId(required!)}, the account that sent the payment.` : ready ? 'Varial opens to sign on Stellar testnet.' : `Connect Varial first, then choose “${verb}”.`}${demo ? ' The demo account signs here, with no wallet needed.' : ''}`}
      </p>
      <p role="status" className={s.sentNote}>{done ? sent : busy === 'demo' ? 'Signing with the demo account. This takes a few seconds.' : ''}</p>
      <p role="alert" className={s.error}>{error}</p>
    </div>
  )
}
