import type { Deposit } from '@/lib/types'
import { ExplorerLink } from '@/components/app/Explorer'
import { day, stepWords } from '@/components/app/format'
import s from './public.module.css'

// What has happened so far, each step linked to its transaction, then what comes next.
export function RefundTrack({ deposit: d }: { deposit: Deposit }) {
  const refunding = d.state === 'claimed' || d.state === 'challenged'
  return (
    <section className={s.card} aria-labelledby="track-title">
      <h2 id="track-title" className={s.cardTitle}>Progress</h2>
      <ol role="list" className={s.track}>
        {d.timeline.map((step, i) => (
          <li key={`${step.kind}-${i}`} data-done>
            <span>{stepWords[step.kind]}</span>
            <span className={s.trackMeta}>
              <time dateTime={step.at} suppressHydrationWarning>{day(step.at)}</time>
              {step.tx && <ExplorerLink tx={step.tx}>View<span className="visually-hidden"> the transaction: {stepWords[step.kind]}</span></ExplorerLink>}
            </span>
          </li>
        ))}
        {refunding && <li><span>Money sent back</span><span className={s.trackMeta}>Next</span></li>}
      </ol>
    </section>
  )
}
