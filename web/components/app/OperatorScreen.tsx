'use client'

import Link from 'next/link'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { PillButton } from '@/components/kit/PillButton'
import type { Balance, Deposit, Overview } from '@/lib/types'
import { useNews } from './Announcer'
import { Countdown, useNow } from './Countdown'
import { DepositActions } from './DepositActions'
import { clock, creditText, duration, formatAmount, newsOf, nextMoment, reasonText, toUnits } from './format'
import { Money } from './Money'
import { Notice, Skeleton } from './Notice'
import { ShortId } from './ShortId'
import { StatePill } from './StatePill'
import { usePoll } from './usePoll'
import { MakePayment, PayFromWallet } from '@/components/public/MakePayment'
import shared from './app.module.css'
import styles from './operator.module.css'

const PAGE = 10
const depositHref = (d: Deposit) => `/deposits/${encodeURIComponent(d.id)}`

function UnclaimedRow({ deposit: d, overview, refresh }: { deposit: Deposit; overview?: Overview; refresh: () => void }) {
  const u = d.unclaimed
  const moment = nextMoment(d)
  const credit = creditText(d)
  return (
    <li className={styles.row} data-focus-home="link">
      <div className={styles.rowHead}>
        <Link href={depositHref(d)} className={`serif ${styles.amount}`}>
          <Money amount={d.amount} token={d.token} />
        </Link>
        <StatePill state={d.state} />
      </div>
      <div className={styles.rowBody}>
        <p>{reasonText(d)}</p>
        {credit && <p className={styles.credit}>{credit}</p>}
        {!credit && d.error && <p className={styles.fieldError}>{d.error}</p>}
        <p className={styles.meta}>
          <span>
            From <ShortId value={d.sender} copy="the sender address" />
          </span>
          {u?.needsId && <span>{u.refundTo ? 'The exchange named its customer' : 'Sent by an exchange, which has to name its customer'}</span>}
          {u?.approved ? <span>Refund approved</span> : u?.needsApproval && <span>Large amount, needs approval</span>}
        </p>
      </div>
      <div className={styles.rowSide}>
        {moment && (
          <p className={styles.time}>
            <Countdown to={moment.at} before={moment.before} after={moment.after} />
          </p>
        )}
        {overview && (
          <div className={styles.actions}>
            <DepositActions deposit={d} overview={overview} onDone={refresh} />
          </div>
        )}
      </div>
    </li>
  )
}

function Unclaimed({ deposits, overview, refresh, live, error, loading }: { live: boolean; deposits?: Deposit[]; overview?: Overview; refresh: () => void; error?: string; loading: boolean }) {
  const waiting = deposits?.filter((d) => d.state === 'parked' || d.state === 'claimed' || d.state === 'challenged')
  return (
    <section className={shared.card} aria-labelledby="unclaimed-title" data-focus-home>
      <h2 id="unclaimed-title" className={shared.cardTitle}>
        Unclaimed payments{waiting?.length ? ` (${waiting.length})` : ''}
      </h2>
      <p className={shared.cardLead}>Money that could not be matched. The contract holds each one until its sender decides.{live && overview?.shared && ' You can approve or hold a payment sent from the wallet you connect.'}</p>
      {!waiting && loading && <Skeleton />}
      {!waiting && error && <p className={styles.empty}>The list cannot be loaded. {error} It is tried again every few seconds.</p>}
      {waiting?.length === 0 && (
        <p className={styles.empty}>
          Everything is matched. A payment without a number, or with one that is not on record, would wait here
          {overview?.shared ? '. Make a payment without a number to see it.' : '.'}
        </p>
      )}
      {!!waiting?.length && (
        <ul role="list" className={styles.rows}>
          {waiting.map((d) => (
            <UnclaimedRow key={d.id} deposit={d} overview={live ? overview : undefined} refresh={refresh} />
          ))}
        </ul>
      )}
    </section>
  )
}

function AllDeposits({ deposits, error, loading }: { deposits?: Deposit[]; error?: string; loading: boolean }) {
  const [shown, setShown] = useState(PAGE)
  const list = useRef<HTMLUListElement>(null)
  const from = useRef(PAGE)
  // After "Show more", focus moves to the first payment that was added.
  useEffect(() => {
    if (shown > PAGE) list.current?.querySelectorAll('a')[from.current]?.focus()
  }, [shown])
  return (
    <section className={shared.card} aria-labelledby="all-title">
      <h2 id="all-title" className={shared.cardTitle}>
        All payments
      </h2>
      {!deposits && loading && <Skeleton />}
      {!deposits && error && <p className={styles.empty}>The list cannot be loaded. {error} It is tried again every few seconds.</p>}
      {deposits?.length === 0 && <p className={styles.empty}>No payments yet. The first one appears here a few seconds after it is sent.</p>}
      {!!deposits?.length && (
        <ul ref={list} role="list" className={styles.list}>
          {deposits.slice(0, shown).map((d) => (
            <li key={d.id}>
              <Link href={depositHref(d)} className={styles.item}>
                <Money amount={d.amount} token={d.token} className={styles.itemAmount} />
                <span className={styles.itemWho}>{whoFor(d)}</span>
                <span className={styles.itemWhen}>{clock(d.arrivedAt)}</span>
                <span className={styles.itemState}>
                  <StatePill state={d.state} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {deposits && deposits.length > shown && (
        <div className={shared.cardFoot}>
          <PillButton variant="ghost" chip={false} onClick={() => { from.current = shown; setShown(shown + 20) }}>
            Show more<span className="visually-hidden"> payments</span>
          </PillButton>
        </div>
      )}
    </section>
  )
}

function whoFor(d: Deposit): string {
  const to = d.unclaimed?.creditTo ?? d.namedId
  if (!to) return 'No number'
  return BigInt(/^\d+$/.test(to) ? to : 0) >= 1_000_000_000n ? `Invoice ${to}` : `Customer ${to}`
}

function BalanceCard({ balance: b }: { balance: Balance }) {
  const facts = [
    { name: 'Held for matched payments', value: (toUnits(b.held) - toUnits(b.parked)) },
    { name: 'Held as unclaimed', value: toUnits(b.parked) },
    { name: 'Being recorded', value: toUnits(b.waiting) },
  ]
  return (
    <li className={styles.balance}>
      <div className={styles.rowHead}>
        <Money amount={b.balance} token={b.token} className={`serif ${styles.amount}`} />
        <span className={`${shared.state} ${b.ok ? shared.done : shared.failed}`}><span className="visually-hidden">Status: </span>{b.ok ? 'Adds up' : 'Does not add up'}</span>
      </div>
      <dl className={styles.facts}>
        {facts.map((f) => (
          <div key={f.name}>
            <dt>{f.name}</dt>
            <dd>{formatUnits(f.value)}<span className="visually-hidden"> {b.token}</span></dd>
          </div>
        ))}
      </dl>
      {!b.ok && (
        <p className={styles.fieldError}>
          {b.problem ?? `The contract holds ${formatAmount(b.unmatched)} ${b.token} that no payment explains. Moving money to the treasury is stopped until it adds up.`}
        </p>
      )}
    </li>
  )
}

function formatUnits(units: bigint): string {
  const abs = units < 0n ? -units : units
  return formatAmount(`${units < 0n ? '-' : ''}${abs / 10_000_000n}.${String(abs % 10_000_000n).padStart(7, '0')}`)
}

function Watcher({ watcher }: { watcher: Overview['watcher'] }) {
  const now = useNow()
  const age = watcher.lastRunAt ? Math.max(0, Math.round((now - Date.parse(watcher.lastRunAt)) / 1000)) : null
  const late = age === null || age > 60
  const word = watcher.error ? 'Has a problem' : late ? 'Not running' : 'Watching'
  return (
    <section className={shared.card} aria-labelledby="watcher-title">
      <div className={styles.rowHead}>
        <h2 id="watcher-title" className={shared.cardTitle}>
          Payment watcher
        </h2>
        <span className={`${shared.state} ${watcher.error || late ? shared.failed : shared.done}`}><span className="visually-hidden">Status: </span>{word}</span>
      </div>
      <p className={shared.cardLead}>
        {age === null
          ? 'It has not run yet. New payments appear once it starts.'
          : `Last looked ${age < 5 ? 'just now' : age < 120 ? `${age} seconds ago` : `at ${clock(watcher.lastRunAt!)}`}, up to ledger ${watcher.lastLedger.toLocaleString('en')}.`}
        {late && age !== null && ' Payments sent since then are safe in the contract and are picked up when it runs again.'}
      </p>
      {watcher.error && <p className={styles.fieldError}>{watcher.error}</p>}
    </section>
  )
}

type Live<T> = { data?: T; error?: string; loading: boolean }
type ViewProps = {
  overview: Live<Overview>
  unclaimed: Live<{ deposits: Deposit[] }>
  all: Live<{ deposits: Deposit[] }>
  refresh: () => void
  /** The payment form. Left out where the screen is only shown, and then the buttons are too. */
  pay?: ReactNode
}

export function OperatorScreen() {
  const overview = usePoll<Overview>('/api/overview')
  const unclaimed = usePoll<{ deposits: Deposit[] }>('/api/deposits?view=unclaimed')
  const all = usePoll<{ deposits: Deposit[] }>('/api/deposits?view=all')
  const refresh = () => {
    overview.refresh()
    unclaimed.refresh()
    all.refresh()
  }
  useNews(useMemo(() => all.data?.deposits.map(newsOf), [all.data]))
  return (
    <main id="main-content" className={shared.main}>
      <OperatorView overview={overview} unclaimed={unclaimed} all={all} refresh={refresh} pay={overview.data && <Pay overview={overview.data} onSent={refresh} />} />
    </main>
  )
}

function Pay({ overview: o, onSent }: { overview: Overview; onSent: () => void }) {
  return (
    <section id="pay" className={shared.card} aria-labelledby="pay-title">
      <h2 id="pay-title" className={shared.cardTitle}>Make a payment</h2>
      <p className={shared.cardLead}>
        On testnet, refunds wait {duration(o.window)}, and unclaimed money can go back after {duration(o.expiry)}. The usual settings are 24 hours and 30 days.
        {o.shared && ' Everyone using Rossby on testnet sees the same payments.'}
      </p>
      <div className={styles.pay}>
        <MakePayment overview={o} onSent={onSent} />
        <details className={styles.payMore}>
          <summary>Pay from the wallet itself</summary>
          <PayFromWallet intake={o.intake} />
        </details>
      </div>
    </section>
  )
}

// The screen itself, from data it is given.
export function OperatorView({ overview, unclaimed, all, refresh, pay }: ViewProps) {
  const o = overview.data
  const stale = (overview.error && o) || (unclaimed.error && unclaimed.data)

  return (
    <>
      <h1 className={`serif ${shared.title}`}>Payments</h1>
      <p className={shared.subtitle}>
        Matched payments go to the treasury. The rest wait here for their owner{o ? `, for up to ${duration(o.expiry)}` : ''}
        {o?.shared ? ' on testnet.' : '.'}
      </p>
      {pay && <a href="#pay" className={styles.toPay}>Make a payment</a>}

      {o?.paused && (
        <Notice tone="warn" title="The contract is paused">
          Nothing moves until it is started again. Money already received stays where it is, and you can still approve or hold a refund.
        </Notice>
      )}
      {stale && <Notice tone="warn">These figures may be old. {overview.error ?? unclaimed.error} Trying again every few seconds.</Notice>}
      {!o && overview.error && (
        <Notice tone="problem" title="The contract cannot be read right now" action={<PillButton variant="ghost" chip={false} onClick={refresh}>Try again</PillButton>}>
          {overview.error}
        </Notice>
      )}
      {o && !o.balances.every((b) => b.ok) && (
        <Notice tone="problem" title="A balance does not add up">
          {o.balances.filter((b) => !b.ok).map((b) => b.token).join(' and ')} needs a look. See the balance check on this page.
        </Notice>
      )}

      <div className={styles.columns}>
        <div>
          <Unclaimed deposits={unclaimed.data?.deposits} error={unclaimed.error} loading={unclaimed.loading} overview={o} refresh={refresh} live={!!pay} />
          <AllDeposits deposits={all.data?.deposits} error={all.error} loading={all.loading} />
        </div>
        <div>
          {pay}
          <section className={shared.card} aria-labelledby="balance-title">
            <h2 id="balance-title" className={shared.cardTitle}>
              Balance check
            </h2>
            <p className={shared.cardLead}>What the contract holds, against every payment on record.</p>
            {o && !o.balances.length ? (
              <p className={styles.empty}>Each token gets its own check here once the contract accepts it.</p>
            ) : o ? (
              <ul role="list" className={styles.balances}>
                {o.balances.map((b) => (
                  <BalanceCard key={b.token} balance={b} />
                ))}
              </ul>
            ) : overview.loading ? (
              <Skeleton rows={2} />
            ) : (
              <p className={styles.empty}>Shown once the contract can be read.</p>
            )}
          </section>
          {o && <Watcher watcher={o.watcher} />}
        </div>
      </div>
    </>
  )
}
