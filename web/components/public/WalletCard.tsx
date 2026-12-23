'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import type { Deposit, Overview } from '@/lib/types'
import { announce } from '@/components/app/Announcer'
import { CopyButton } from '@/components/app/CopyButton'
import { ShortId } from '@/components/app/ShortId'
import { StatePill } from '@/components/app/StatePill'
import { day, formatAmount } from '@/components/app/format'
import { PillButton } from '@/components/kit/PillButton'
import { message } from './api'
import { money } from './format'
import { useLive } from './useLive'
import { ConnectWallet, useConnect } from './ConnectWallet'
import { usePhoneReady } from './PhoneLink'
import { disconnectWallet, fundWallet, useWallet } from './wallet'
import s from './public.module.css'

// Connects a wallet, fills an empty test account, and lists the payments it sent that nobody could match.
export function WalletCard() {
  const wallet = useWallet()
  const overview = useLive<Overview>('/api/overview', 30000)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // A change in the wallet settles whatever went wrong before it.
  useEffect(() => setError(null), [wallet.address, wallet.testnet])
  const phoneReady = usePhoneReady()
  const connecting = useConnect('Wallet connected.', setError)
  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true)
    setError(null)
    try {
      await work()
      announce(done)
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  const ready = wallet.address && wallet.testnet
  const empty = ready && wallet.xlm !== null && Number(wallet.xlm) === 0

  return (
    <section className={s.card} aria-labelledby="wallet-title" data-focus-home="title">
      <h2 id="wallet-title" className={s.cardTitle}>Your wallet</h2>
      {!ready && (
        <>
          <p className={s.lead} role="status">
            {wallet.address
              ? 'Varial is on another network. In Varial, open Settings, then Network, and choose Testnet.'
              : 'Connect the wallet you paid from, and we’ll look for its payments.'}
          </p>
          {!wallet.address && (
            <div className={s.walletRow}>
              <ConnectWallet {...connecting} />
              <p className={s.hint}>
                {phoneReady ? 'Use the Varial extension in this browser, or the Varial app on your phone. Both on Stellar testnet.' : 'Uses the Varial extension in this browser, on Stellar testnet.'}
              </p>
            </div>
          )}
        </>
      )}
      {ready && (
        <>
          <p className={s.lead}>
            {wallet.via === 'phone' ? 'Connected from your phone: ' : 'Connected: '}<ShortId value={wallet.address!} />
            {wallet.xlm !== null && !empty && `, with ${formatAmount(wallet.xlm)} test XLM`}
          </p>
          {empty && (
            <div className={s.walletRow}>
              <PillButton onClick={() => run(fundWallet, 'Test XLM added.')} busy={busy}>{busy ? 'Adding test XLM' : 'Get free test XLM'}</PillButton>
              <p className={s.hint}>This account is empty. Test XLM is free, only works on testnet and has no value.</p>
            </div>
          )}
          <Sent sender={wallet.address!} />
          {overview.data?.demo && !empty && (
            <div className={s.demo}>
              <h3 className={s.cardTitle}>Try it with this wallet</h3>
              <p>In Varial, send a few XLM to this address and leave the memo empty. The payment shows up above in under a minute.</p>
              <div className={s.address}>
                <code>{overview.data.intake}</code>
                <CopyButton value={overview.data.intake} label="Copy the test address" />
              </div>
            </div>
          )}
        </>
      )}
      {wallet.address && (
        <button type="button" className={s.textButton} onClick={() => run(disconnectWallet, 'Wallet disconnected.')}>Disconnect wallet</button>
      )}
      <p role="alert" className={s.error}>{wallet.address && !wallet.testnet ? '' : error}</p>
    </section>
  )
}

function Sent({ sender }: { sender: string }) {
  const list = useLive<{ deposits: Deposit[] }>(`/api/deposits?sender=${sender}`, 4000)
  const mine = list.data?.deposits
  return (
    <div className={s.sent}>
      <h3 className={s.cardTitle}>Payments from this wallet that need you</h3>
      {list.error && <p className={s.hint}>{list.error} Trying again every few seconds.</p>}
      {!mine && !list.error && <p className={s.hint}>Looking for payments.</p>}
      {mine?.length === 0 && <p className={s.hint}>None right now.</p>}
      {!!mine?.length && (
        <ul role="list" className={s.pick}>
          {mine.map((d) => (
            <li key={d.id}>
              <Link href={`/claim/${d.id}`}>
                <span className={s.pickMain}>
                  <strong>{money(d.amount, d.token)}</strong>
                  <span className={s.hint} suppressHydrationWarning>Sent {day(d.arrivedAt)}</span>
                </span>
                <StatePill state={d.state} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
