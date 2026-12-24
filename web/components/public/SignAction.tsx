'use client'

import { useEffect, useRef, useState } from 'react'
import type { ActionRequest } from '@/lib/types'
import { announce } from '@/components/app/Announcer'
import { PillButton } from '@/components/kit/PillButton'
import { message } from './api'
import { sign } from './signer'
import { shortId } from '@/components/app/format'
import { ConnectWallet, useConnect } from './ConnectWallet'
import { PhoneAsk } from './PhoneLink'
import { useWallet } from './wallet'
import s from './public.module.css'

// Signs one action with the person's wallet. `prepare` returns the request, or null when the form still needs fixing.
export function SignAction({ prepare, required, verb, onSent, sent = 'Signed and sent. This page updates when the network confirms it.' }: {
  prepare: () => ActionRequest | null
  /** The only account that may sign. Leave out when any account can. */
  required?: string
  /** What signing does, for example "Send it back". */
  verb: string
  onSent?: () => void
  sent?: string
}) {
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [resting, setResting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  const wallet = useWallet()
  const ready = !!wallet.address && wallet.testnet
  const phone = wallet.via === 'phone'
  const connecting = useConnect(`Wallet connected. Next: ${verb}.`, setError)
  const other = ready && required && wallet.address !== required
  const contractSender = required?.startsWith('C') ?? false
  const run = async () => {
    const request = prepare()
    if (!request) return
    setBusy(true)
    announce(phone ? 'Waiting for Varial on your phone.' : 'Waiting for Varial.')
    setDone(false)
    setError(null)
    try {
      await sign(request, required)
      setDone(true)
      setResting(true)
      onSent?.()
      timer.current = setTimeout(() => setResting(false), 15000)
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  // A change in the wallet settles whatever went wrong before it.
  useEffect(() => setError(null), [wallet.address, wallet.testnet])
  const off = busy || connecting.busy !== null || resting

  return (
    <div className={s.sign}>
      {!contractSender && !ready && <ConnectWallet {...connecting} off={off} />}
      {!contractSender && ready && (
        <div className={s.buttons}>
          <PillButton type="submit" onClick={() => run()} busy={off}>
            {busy ? (phone ? 'Waiting for your phone' : 'Waiting for Varial') : verb}
          </PillButton>
        </div>
      )}
      {busy && phone && <PhoneAsk />}
      <p className={s.hint}>
        {contractSender
          ? 'This payment came from a smart wallet, which Varial can’t sign for. Sign with the app that manages that wallet.'
          : `${other ? `Varial is showing ${shortId(wallet.address!)}. ${phone ? 'Disconnect it on the Find a missing payment page, then connect' : 'Switch it to'} ${shortId(required!)}, the account that sent the payment.` : ready ? (phone ? 'Varial on your phone asks you to approve, on Stellar testnet.' : 'Varial opens to sign on Stellar testnet.') : `Connect Varial first, then choose “${verb}”.`}`}
      </p>
      <p role="status" className={s.sentNote}>{done ? sent : ''}</p>
      <p role="alert" className={s.error}>{error}</p>
    </div>
  )
}
