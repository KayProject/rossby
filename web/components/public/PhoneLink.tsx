'use client'

import { useEffect, useRef, useSyncExternalStore } from 'react'
import { CopyButton } from '@/components/app/CopyButton'
import { PillButton, PillLink } from '@/components/kit/PillButton'
import { appLink, phoneReady, stopWaiting } from './phone'
import { QrCode } from './QrCode'
import s from './public.module.css'

const isHandheld = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
/** True on a phone or tablet, where the wallet app can be on the same device. */
export const useHandheld = () => useSyncExternalStore(() => () => {}, isHandheld, () => false)
export const usePhoneReady = () => useSyncExternalStore(() => () => {}, phoneReady, () => false)

// The pairing link as a code to scan, or as a button when this page is open on the phone itself.
export function PhoneLink({ link }: { link: string }) {
  const handheld = useHandheld()
  const panel = useRef<HTMLDivElement>(null)
  // It takes the place of the buttons, so the keyboard carries on from here.
  useEffect(() => panel.current?.focus(), [])
  const code = <QrCode text={link} label="QR code that connects Varial on your phone" />
  return (
    <div ref={panel} tabIndex={-1} role="group" aria-label="Connect your phone" className={s.phone}>
      <p className={s.hint}>
        First set Varial to Testnet: open Settings, then Network. Then {handheld ? 'open it from here' : 'scan this code with the scanner in Varial'} and approve the connection.
      </p>
      {handheld ? <PillLink href={appLink(link)}>Open Varial</PillLink> : code}
      <div className={s.buttons}>
        <CopyButton value={link} label="Copy the connection link" />
        <PillButton variant="ghost" chip={false} onClick={stopWaiting}>Cancel</PillButton>
      </div>
      {handheld && (
        <details className={s.more}>
          <summary>Varial is on another phone</summary>
          {code}
        </details>
      )}
    </div>
  )
}

// Shown while the phone has a transaction to approve.
export function PhoneAsk() {
  const handheld = useHandheld()
  return (
    <div className={s.phone}>
      <p className={s.hint}>Open Varial on your phone, unlock it and approve the request. If nothing appears, check that it is on Testnet and showing the account you connected. The request waits for five minutes.</p>
      <div className={s.buttons}>
        {handheld && <PillLink href={appLink()}>Open Varial</PillLink>}
        <PillButton variant="ghost" chip={false} onClick={stopWaiting}>Stop waiting</PillButton>
      </div>
    </div>
  )
}
