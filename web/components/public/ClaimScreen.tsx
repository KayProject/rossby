'use client'

import Link from 'next/link'
import { useState } from 'react'
import type { Deposit, Overview } from '@/lib/types'
import { useSay } from '@/components/app/Announcer'
import { Spoken } from '@/components/app/Spoken'
import { StatePill } from '@/components/app/StatePill'
import { reasonText, shortId } from '@/components/app/format'
import { usePageTitle } from '@/components/app/usePageTitle'
import { money } from './format'
import { NextStep } from './NextStep'
import { MismatchNotice, PaymentFacts } from './PaymentFacts'
import { RefundTrack } from './RefundTrack'
import { story } from './states'
import { useLive, useNow } from './useLive'
import s from './public.module.css'

export function ClaimScreen({ id }: { id: string }) {
  const found = useLive<{ deposits: Deposit[] }>(`/api/deposits/${encodeURIComponent(id)}`, 3000)
  const overview = useLive<Overview>('/api/overview', 30000)
  const deposits = found.data?.deposits ?? []
  const demo = overview.data?.demo ?? false

  const only = deposits.length === 1 ? deposits[0] : null
  const missing = found.missing || (!!found.data && deposits.length === 0)
  const title = only ? story(only, null).title : null
  useSay(missing ? 'We haven’t received this payment.' : title ? `${title}.` : deposits.length ? `This transaction has ${deposits.length} payments.` : '')
  useSay(found.data && found.error ? found.error : '')
  usePageTitle(only ? `${title}, ${money(only.amount, only.token)}` : null)

  if (missing) return <NotFound id={id} />
  if (!found.data) {
    return (
      <main id="main-content" className={s.main}>
        <h1 className={`serif ${s.title}`}>Looking for your payment</h1>
        <p className={s.subtitle} role="status">{found.error ? `${found.error} Trying again every few seconds.` : 'Checking the transactions we’ve received.'}</p>
      </main>
    )
  }
  if (deposits.length > 1) return <Pick deposits={deposits} />
  return <One deposit={deposits[0]} overview={overview.data} demo={demo && !deposits[0].locked} refresh={found.refresh} error={found.error} />
}

function NotFound({ id }: { id: string }) {
  return (
    <main id="main-content" className={s.main}>
      <h1 className={`serif ${s.title}`}>We haven’t received this payment</h1>
      <p className={s.subtitle}>
        If you sent it in the last minute, keep this page open. It appears here once the network confirms it.
      </p>
      <section className={s.card} aria-labelledby="check-title">
        <h2 id="check-title" className={s.cardTitle}>Worth checking</h2>
        <ul className={s.plain}>
          <li>The hash is complete: <code className={s.break}>{id}</code></li>
          <li>The payment was sent on Stellar testnet, to an address this business gave you.</li>
          <li>Your wallet or exchange shows it as sent, not pending.</li>
        </ul>
        <Link className={s.textLink} href="/claim">Try another transaction hash</Link>
      </section>
    </main>
  )
}

function Pick({ deposits }: { deposits: Deposit[] }) {
  return (
    <main id="main-content" className={s.main}>
      <h1 className={`serif ${s.title}`}>This transaction has {deposits.length} payments</h1>
      <p className={s.subtitle}>Pick the one you’re looking for.</p>
      <ul role="list" className={s.pick}>
        {deposits.map((d) => (
          <li key={d.id}>
            <Link href={`/claim/${d.id}`}>
              <span className={s.pickMain}>
                <strong>{money(d.amount, d.token)}</strong>
                <span className={s.hint}>{d.unclaimed ? reasonText(d) : `From ${shortId(d.sender)}`}</span>
              </span>
              <StatePill state={d.state} />
            </Link>
          </li>
        ))}
      </ul>
    </main>
  )
}

function One({ deposit: d, overview, demo, refresh, error }: { deposit: Deposit; overview?: Overview; demo: boolean; refresh: () => void; error?: string }) {
  const now = useNow(d.state === 'claimed' || d.state === 'challenged')
  const told = story(d, now)
  const [mismatch, setMismatch] = useState(false)
  return (
    <main id="main-content" className={s.main}>
      <h1 className={`serif ${s.title}`}>{told.title}</h1>
      {mismatch && <MismatchNotice />}
      {error && <p className={s.note}>{error} Showing what we last read, and trying again.</p>}
      <div className={s.columns}>
        <div className={s.stack}>
          <section className={s.card} aria-label="Where it stands" data-focus-home>
            <div className={s.amountRow}>
              <p className={`serif ${s.amount}`}>{money(d.amount, d.token)}</p>
              <StatePill state={d.state} />
            </div>
            <p className={s.lead}><Spoken seen={told.body} heard={story(d, now, true).body} /></p>
            {told.key === 'credit-refused' && d.error && <p className={s.error} role="alert">{d.error}</p>}
            <NextStep key={`${d.id}-${told.key}`} deposit={d} demo={demo} onSent={refresh} />
            {demo && overview && (told.key === 'claimed' || told.key === 'parked') && (
              <p className={s.hint}>Demo setting: the waiting time is {overview.window} seconds here. The normal setting is 24 hours.</p>
            )}
          </section>
          <RefundTrack deposit={d} />
        </div>
        <PaymentFacts deposit={d} overview={overview} onMismatch={setMismatch} />
      </div>
      <Link className={s.textLink} href="/claim">Look up another payment</Link>
    </main>
  )
}
