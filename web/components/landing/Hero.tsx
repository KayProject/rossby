import { PillLink } from '@/components/kit/PillButton'
import styles from './Hero.module.css'

const steps = [
  { title: 'Arrived', detail: 'No customer number on it' },
  { title: 'Kept safe', detail: 'Set aside with a public receipt' },
  { title: 'Claimed', detail: 'The sender signed for it' },
  { title: 'Sent home', detail: 'Back to the account it came from' },
]

export function Hero() {
  return (
    <section id="hero" className={styles.frame} aria-labelledby="hero-title">
      <div className={styles.field}>
        <svg className={styles.wave} viewBox="0 0 1200 400" preserveAspectRatio="none" aria-hidden="true">
          <path d="M-60 425C130 350 330 350 520 388S900 440 1260 90" />
        </svg>
        <div className={styles.grid}>
          <div>
            <p className={styles.eyebrow}>For businesses paid on Stellar</p>
            <h1 id="hero-title" className={styles.title}>
              Money without a name finds its way home
            </h1>
            <p className={styles.lead}>
              Someone pays you and leaves out their customer number. Rossby keeps the money safe and lets the
              sender decide: take it back, or put it toward their account or invoice.
            </p>
            <div className={styles.actions}>
              <PillLink href="/operator" className={styles.primary}>
                Open the demo
              </PillLink>
              <PillLink href="/claim" variant="glass" chip={false}>
                Find a payment
              </PillLink>
            </div>
          </div>

          <figure className={styles.card}>
            <figcaption className="visually-hidden">
              An example payment that arrived without a customer number and was returned to its sender
            </figcaption>
            <div className={styles.cardHead}>
              <div>
                <p className={styles.cardLabel}>Example payment</p>
                <p className={`serif ${styles.amount}`}>250 USDC</p>
              </div>
              <span className={styles.status}>Sent home</span>
            </div>
            <ol role="list" className={styles.steps}>
              {steps.map((s) => (
                <li key={s.title}>
                  <strong>{s.title}</strong>
                  <span>{s.detail}</span>
                </li>
              ))}
            </ol>
            <dl className={styles.parties}>
              <div>
                <dt>Came from</dt>
                <dd>GATV&hellip;RFOZ</dd>
              </div>
              <div>
                <dt>Returned to</dt>
                <dd>GATV&hellip;RFOZ</dd>
              </div>
            </dl>
          </figure>
        </div>
      </div>
    </section>
  )
}
