'use client'

import { useState } from 'react'
import { announce } from '@/components/app/Announcer'
import { PillButton } from '@/components/kit/PillButton'
import { message } from './api'
import { PhoneLink, useHandheld, usePhoneReady } from './PhoneLink'
import { connectExtension, connectOnPhone, type Via } from './wallet'
import s from './public.module.css'

export type Connecting = { busy: Via | null; link: string | null; connect: (via: Via) => Promise<void> }

/** Connects a wallet and keeps the state its buttons need. `onError` gets null when a new try starts. */
export function useConnect(done: string, onError: (text: string | null) => void): Connecting {
  const [busy, setBusy] = useState<Via | null>(null)
  const [link, setLink] = useState<string | null>(null)
  const connect = async (via: Via) => {
    setBusy(via)
    onError(null)
    announce(via === 'phone' ? 'Preparing the connection.' : 'Waiting for Varial.')
    try {
      if (via === 'extension') await connectExtension()
      else
        await connectOnPhone((uri) => {
          setLink(uri)
          announce('Ready. Connect with Varial on your phone.')
        })
      announce(done)
    } catch (e) {
      onError(message(e))
    } finally {
      setBusy(null)
      setLink(null)
    }
  }
  return { busy, link, connect }
}

// The ways to connect, the likelier one first. Inside a form, Enter presses the first. `off` holds them while something else runs.
export function ConnectWallet({ busy, link, connect, off = false, children }: Connecting & { off?: boolean; children?: React.ReactNode }) {
  const handheld = useHandheld()
  const phoneReady = usePhoneReady()
  const ways: { via: Via; label: string }[] = phoneReady
    ? [{ via: 'extension', label: 'Varial extension' }, { via: 'phone', label: 'Varial on your phone' }]
    : [{ via: 'extension', label: 'Connect wallet' }]
  if (handheld) ways.reverse()
  if (link) return <PhoneLink link={link} />
  return (
    <div className={s.buttons}>
      {ways.map(({ via, label }, i) => (
        <PillButton key={via} type={i ? 'button' : 'submit'} variant={i ? 'ghost' : 'solid'} chip={!i} onClick={() => connect(via)} busy={off || busy !== null}>
          {busy === via ? (via === 'phone' ? 'Waiting for your phone' : 'Waiting for Varial') : label}
        </PillButton>
      ))}
      {children}
    </div>
  )
}
