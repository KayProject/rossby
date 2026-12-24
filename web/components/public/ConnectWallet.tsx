'use client'

import { useState } from 'react'
import { announce } from '@/components/app/Announcer'
import { PillButton } from '@/components/kit/PillButton'
import { message } from './api'
import { PhoneLink, useHandheld, usePhoneReady } from './PhoneLink'
import { connectExtension, connectOnPhone, type Via } from './wallet'
import s from './public.module.css'

export type Connecting = { busy: Via | null; again: boolean; link: string | null; connect: (via: Via) => Promise<void> }

/** Connects a wallet and keeps the state its buttons need. `onError` gets null when a new try starts. */
export function useConnect(done: string, onError: (text: string | null) => void): Connecting {
  const [busy, setBusy] = useState<Via | null>(null)
  const [link, setLink] = useState<string | null>(null)
  const [again, setAgain] = useState(false)
  const connect = async (via: Via) => {
    setBusy(via)
    setAgain(false)
    onError(null)
    announce(via === 'phone' ? 'Connecting.' : 'Waiting for Varial.')
    try {
      if (via === 'extension') await connectExtension()
      else
        await connectOnPhone((uri) => {
          setLink(uri)
          announce('Ready. Open Varial on your phone.')
        }, () => {
          setAgain(true)
          announce('Still connecting.')
        })
      announce(done)
    } catch (e) {
      onError(message(e))
    } finally {
      setBusy(null)
      setLink(null)
    }
  }
  return { busy, again, link, connect }
}

// The ways to connect, the likelier one first. Inside a form, Enter presses the first. `off` holds them while something else runs.
export function ConnectWallet({ busy, again, link, connect, off = false }: Connecting & { off?: boolean }) {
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
          {busy === via ? (via !== 'phone' ? 'Waiting for Varial' : again ? 'Still connecting' : 'Connecting') : label}
        </PillButton>
      ))}
    </div>
  )
}
