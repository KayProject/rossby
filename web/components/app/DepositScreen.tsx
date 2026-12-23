'use client'

import Link from 'next/link'
import { useMemo } from 'react'
import { PillButton, PillLink } from '@/components/kit/PillButton'
import type { Deposit, Overview, TimelineStep } from '@/lib/types'
import { useNews, useSay } from './Announcer'
import { Countdown } from './Countdown'
import { DepositActions } from './DepositActions'
import { ExplorerLink } from './Explorer'
import { creditText, day, duration, formatAmount, nameOfNumber, newsOf, nextMoment, reasonText, stateWords, stepWords } from './format'
import { Money } from './Money'
import { Notice, Skeleton } from './Notice'
import { OriginalPaymentCheck } from './OriginalPaymentCheck'
import { ShortId } from './ShortId'
import { StatePill } from './StatePill'
import { usePageTitle } from './usePageTitle'
import { usePoll } from './usePoll'
import shared from './app.module.css'
import styles from './operator.module.css'

type Next = { title: string; detail: React.ReactNode }

// What is still to come, so the line shows where the payment is heading as well as where it has been.
function ahead(d: Deposit, o?: Overview): Next[] {
  const u = d.unclaimed
  const treasury: Next = { title: 'Move to the treasury', detail: 'Happens by itself.' }
  if (d.state === 'seen') return [{ title: 'Match it to its owner', detail: 'Usually takes a few seconds.' }]
  if (d.state === 'receipted' || d.state === 'sweeping' || (d.state === 'credited' && !d.timeline.some((s) => s.kind === 'swept'))) return [treasury]
  if (!u) return []
  const moment = nextMoment(d)
  const clock = moment && <Countdown to={moment.at} before={moment.before} after={moment.after} />
  if (d.state === 'parked') {
    if (u.creditTo) return [{ title: `Credit ${nameOfNumber(u.creditTo)}`, detail: <>{d.error ?? 'Accepted as soon as the number is checked.'} {clock}</> }]
    return [
      {
        title: u.needsId ? 'The exchange names its customer' : 'The sender asks for it back, or for credit',
        detail: clock,
      },
      { title: 'Send it back', detail: o ? `${duration(o.window)} after the request${o.demo ? ' (demo setting)' : ''}${u.needsApproval ? ', once approved' : ''}.` : null },
    ]
  }
  if (d.state === 'claimed') return [{ title: u.needsApproval && !u.approved ? 'Approve, then send it back' : 'Send it back', detail: clock }]
  if (d.state === 'challenged') return [{ title: u.approved ? 'Send it back' : u.needsId && !u.refundTo ? 'Approve, then send it back' : 'Approve, or wait for the claim time to end', detail: clock }]
  return []
}

function stepNote(step: TimelineStep, d: Deposit): string | null {
  if (step.kind === 'parked') return reasonText(d)
  if ((step.kind === 'credit_requested' || step.kind === 'credited') && d.unclaimed?.creditTo) return `For ${nameOfNumber(d.unclaimed.creditTo)}.`
  if (step.kind === 'receipted' && d.namedId && !d.unclaimed) return `For ${nameOfNumber(d.namedId)}.`
  return null
}

type Level = 2 | 3

function Timeline({ deposit: d, overview, level }: { deposit: Deposit; overview?: Overview; level: Level }) {
  const Step = level === 3 ? 'h4' : 'h3'
  const next = ahead(d, overview)
  return (
    <ol role="list" className={styles.timeline}>
      {d.timeline.map((s, i) => (
        <li key={`${s.kind}-${i}`} className={`${styles.step} ${!next.length && i === d.timeline.length - 1 ? styles.last : ''}`}>
          <Step className={styles.stepTitle}>{stepWords[s.kind]}</Step>
          <p className={styles.stepMeta}>
            <time dateTime={s.at}>{day(s.at)}</time>
            {stepNote(s, d) && <span>{stepNote(s, d)}</span>}
          </p>
          {s.tx && <ExplorerLink tx={s.tx}>Transaction {s.tx.slice(0, 8)}<span className="visually-hidden"> for {stepWords[s.kind]}</span></ExplorerLink>}
        </li>
      ))}
      {next.map((n, i) => (
        <li key={n.title} className={`${styles.step} ${i === 0 ? styles.now : styles.later}`} aria-current={i === 0 ? 'step' : undefined}>
          <Step className={styles.stepTitle}>
            {n.title}
            <span className="visually-hidden">{i === 0 ? ' (next)' : ' (later)'}</span>
          </Step>
          {n.detail && <p className={styles.stepMeta}>{n.detail}</p>}
        </li>
      ))}
    </ol>
  )
}

function Destination({ deposit: d, level }: { deposit: Deposit; level: Level }) {
  const Title = level === 3 ? 'h3' : 'h2'
  const u = d.unclaimed
  if (!u || d.state === 'credited') return null
  const sent = d.state === 'refunded'
  const address = u.refundTo ?? d.sender
  const waitsForName = u.needsId && !u.refundTo && !sent
  return (
    <section className={shared.card} aria-label={`${sent ? 'Where it was sent' : 'Where a refund goes'}: ${formatAmount(d.amount)} ${d.token}`}>
      <Title className={shared.cardTitle}>
        {sent ? 'Where it was sent' : 'Where a refund goes'}
      </Title>
      {waitsForName ? (
        <p className={shared.cardLead}>
          It came from an exchange, where many customers share one address. The exchange names the customer first, so the refund reaches the right person.
        </p>
      ) : (
        <>
          <p className={shared.cardLead}>{u.refundTo ? 'The customer account named by the exchange that sent it.' : `The address that sent it.${sent ? '' : ' It cannot be changed.'}`}</p>
          <p className={styles.address}>
            <code>{address}</code>
          </p>
        </>
      )}
      <div className={shared.cardFoot}>
        {/* A customer account at an exchange sits under the sender's own address. */}
        <ExplorerLink {...(d.sender.startsWith('C') ? { contract: d.sender } : { account: d.sender })}>See the sending account</ExplorerLink>
        {u.refundTx && <ExplorerLink tx={u.refundTx}>Refund transaction</ExplorerLink>}
      </div>
    </section>
  )
}

function One({ deposit: d, overview, refresh, level }: { deposit: Deposit; overview?: Overview; refresh: () => void; level: Level }) {
  const Amount = level === 3 ? 'h2' : 'h1'
  const Title = level === 3 ? 'h3' : 'h2'
  const sum = `${formatAmount(d.amount)} ${d.token}`
  const u = d.unclaimed
  const credit = creditText(d)
  return (
    <>
      <div className={styles.head}>
        <Amount id={`amount-${d.id}`} className={`serif ${shared.title}`}>
          <Money amount={d.amount} token={d.token} />
        </Amount>
        <StatePill state={d.state} />
      </div>
      <p className={shared.subtitle}>{credit ?? (u ? reasonText(d) : d.namedId ? `Paid to ${nameOfNumber(d.namedId)}.` : 'Being matched now.')}</p>
      {d.error && !credit && <Notice tone="warn">{d.error}</Notice>}
      {overview && u && (
        <div className={styles.headActions}>
          <DepositActions deposit={d} overview={overview} onDone={refresh} />
          {(u.can.claim || u.can.credit) && (
            <PillLink variant="ghost" chip={false} href={`/claim/${encodeURIComponent(d.id)}`}>
              Open the sender&rsquo;s page
            </PillLink>
          )}
        </div>
      )}
      <section className={shared.card} aria-label={`Progress: ${sum}`}>
        <Title className={shared.cardTitle}>Progress</Title>
        <Timeline deposit={d} overview={overview} level={level} />
      </section>
      <Destination deposit={d} level={level} />
      {overview && <OriginalPaymentCheck deposit={d} overview={overview} level={level} />}
      <section className={shared.card} aria-label={`Details: ${sum}`}>
        <dl className={styles.facts}>
          <div>
            <dt>Sender</dt>
            <dd>
              <ShortId value={d.sender} copy="the sender address" />
            </dd>
          </div>
          <div>
            <dt>Payment number</dt>
            <dd>
              <ShortId value={d.id} copy="the payment number" />
            </dd>
          </div>
          <div>
            <dt>Paid to</dt>
            <dd>{d.route === 'contract' ? 'The contract' : 'The intake account'}</dd>
          </div>
        </dl>
      </section>
    </>
  )
}

export function DepositScreen({ id }: { id: string }) {
  const overview = usePoll<Overview>('/api/overview')
  const { data, error, status, loading, refresh } = usePoll<{ deposits: Deposit[] }>(`/api/deposits/${encodeURIComponent(id)}`)
  const deposits = data?.deposits ?? []
  const missing = !loading && (status === 404 || (data && !deposits.length))
  const only = deposits.length === 1 ? deposits[0] : null
  useSay(missing ? 'No payment found.' : deposits.length ? 'Payment found.' : '')
  useNews(useMemo(() => data?.deposits.map(newsOf), [data]))
  usePageTitle(only ? `${formatAmount(only.amount)} ${only.token} payment, ${stateWords[only.state].toLowerCase()}` : null)
  const reload = () => {
    refresh()
    overview.refresh()
  }

  return (
    <main id="main-content" className={`${shared.main} ${shared.narrow}`}>
      <Link href="/operator" className={styles.back}>
        All payments
      </Link>
      {overview.data?.paused && (
        <Notice tone="warn" title="The contract is paused">
          Nothing moves until it is started again. The money stays where it is.
        </Notice>
      )}
      {error && data && <Notice tone="warn">This may be old. {error} Trying again every few seconds.</Notice>}
      {loading && (
        <>
          <h1 className={`serif ${shared.title}`}>Payment</h1>
          <Skeleton rows={4} />
        </>
      )}
      {missing && !deposits.length && (
        <>
          <h1 className={`serif ${shared.title}`}>No payment found</h1>
          <p className={shared.subtitle}>
            Nothing on record has this number. A new payment takes a few seconds to appear, and this page checks again by itself.
          </p>
          <div className={styles.headActions}>
            <PillLink href="/operator" chip={false}>
              See all payments
            </PillLink>
          </div>
        </>
      )}
      {!missing && error && !data && (
        <>
          <h1 className={`serif ${shared.title}`}>Payment</h1>
          <Notice tone="problem" title="This payment cannot be loaded right now" action={<PillButton variant="ghost" chip={false} onClick={reload}>Try again</PillButton>}>
            {error}
          </Notice>
        </>
      )}
      {deposits.length > 1 && <h1 className="visually-hidden">{deposits.length} payments from one transaction</h1>}
      {deposits.length > 1 && (
        <Notice title="This payment was split in two">The invoice took what it asked for. The rest is on record as its own payment.</Notice>
      )}
      {deposits.map((d) => (
        <article key={d.id} data-focus-home="title" className={styles.deposit} aria-labelledby={`amount-${d.id}`}>
          <One deposit={d} overview={overview.data} refresh={reload} level={deposits.length > 1 ? 3 : 2} />
        </article>
      ))}
    </main>
  )
}
