'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { CaretDown } from '@phosphor-icons/react'
import { disconnectWallet, useWallet } from '@/components/public/wallet'
import { announce } from './Announcer'
import { spokenId, walletId } from './format'
import styles from './app.module.css'

// The connected address in the bar. Pressing it shows the way to disconnect.
export function WalletMenu() {
  const { address } = useWallet()
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const id = useId()

  useEffect(() => {
    if (!open) return
    const away = (e: Event) => { if (!root.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', away)
    document.addEventListener('focusin', away)
    return () => {
      document.removeEventListener('pointerdown', away)
      document.removeEventListener('focusin', away)
    }
  }, [open])
  useEffect(() => { if (!address) setOpen(false) }, [address])

  if (!address) return null
  const leave = () => {
    // The page forgets the wallet at once. Telling the phone can take longer, or fail.
    disconnectWallet().catch(() => {})
    announce('Wallet disconnected.')
  }
  return (
    <div
      ref={root}
      className={styles.walletMenu}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !open) return
        setOpen(false)
        trigger.current?.focus()
      }}
    >
      <button ref={trigger} type="button" className={styles.wallet} title={address} aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}>
        <span aria-hidden="true">{walletId(address)}</span>
        <span className="visually-hidden">Your wallet, {spokenId(address, 6, 4)}</span>
        <CaretDown size={12} weight="bold" aria-hidden="true" />
      </button>
      {open && (
        <div id={id} className={styles.walletPanel}>
          <button type="button" onClick={leave}>Disconnect wallet</button>
        </div>
      )}
    </div>
  )
}
