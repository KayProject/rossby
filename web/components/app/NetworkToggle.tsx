'use client'

import { useState } from 'react'
import { ConfirmDialog } from './ConfirmDialog'
import styles from './app.module.css'

// Shows the network in use. Mainnet opens a notice, and testnet stays selected.
export function NetworkToggle() {
  const [asked, setAsked] = useState(false)
  return (
    <>
      <div role="group" aria-label="Network" className={styles.network}>
        <button type="button" aria-pressed={true}><span>Testnet</span></button>
        <button type="button" aria-pressed={false} aria-haspopup="dialog" onClick={() => setAsked(true)}><span>Mainnet</span></button>
      </div>
      <ConfirmDialog open={asked} title="Mainnet is coming soon" cancel="Stay on testnet" onCancel={() => setAsked(false)}>
        You’re on testnet, so no real money moves here.
      </ConfirmDialog>
    </>
  )
}
