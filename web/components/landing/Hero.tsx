/* eslint-disable @next/next/no-img-element -- stills already at their final size */
import Link from 'next/link'
import { ArrowUpRight } from '@phosphor-icons/react/dist/ssr'
import { HeroVideo } from './HeroVideo'
import styles from './Hero.module.css'

export function Hero() {
  return (
    <section id="hero" className={styles.frame} aria-labelledby="hero-title">
      <div className={styles.field} style={{ backgroundImage: 'url(/hero/glow.jpg)' }}>
        <div className={styles.grid}>
          <div className={styles.copy}>
            <p className={styles.eyebrow}>
              <span className={styles.ring} aria-hidden="true" />
              For businesses paid on Stellar
            </p>
            <h1 id="hero-title" className={styles.title}>
              Money without a name finds its way home
            </h1>
            <p className={styles.lead}>
              Someone pays you and leaves out their customer number. Rossby holds the money in a contract and lets the
              sender decide: take it back, or put it toward their account or invoice.
            </p>
            <div className={styles.actions}>
              <Link href="/operator" className="btn btn-lg btn-light">
                Open app
              </Link>
              <a href="#how" className="btn btn-lg btn-outline-light">
                How it works
              </a>
            </div>
          </div>

          <div className={styles.orbit} aria-hidden="true">
            <div className={styles.ringLine} />
            <div className={styles.window}>
              <HeroVideo poster="/hero/landscape-poster.jpg" />
            </div>
          </div>

          <aside className={styles.side}>
            <div className={styles.card}>
              <img src="/hero/cells.jpg" alt="" className={styles.media} />
            </div>
            <Link href="/claim" className={styles.caption}>
              <span>Find a payment</span>
              <span className={styles.captionMuted}>Sender&rsquo;s view</span>
              <ArrowUpRight size={18} weight="bold" aria-hidden="true" className={styles.captionIcon} />
            </Link>
          </aside>
        </div>

        <p className={styles.giant} aria-hidden="true">
          {[...'ROSSBY'].map((letter, i) => (
            <span key={i}>{letter}</span>
          ))}
        </p>
      </div>
    </section>
  )
}
