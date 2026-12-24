import Link from 'next/link'
import { ArrowUp } from '@phosphor-icons/react/dist/ssr'
import { Logo } from '@/components/brand/Logo'
import { legalLinks } from '@/components/site/Footer'
import { SoonPill } from '@/components/site/SoonPill'
import { Year } from '@/components/site/Year'
import styles from './LandingFooter.module.css'

const columns = [
  {
    title: 'Product',
    links: [
      { href: '/operator', label: 'Operator view' },
      { href: '/claim', label: 'Find a payment' },
      { href: '/custodian', label: 'For exchanges' },
      { href: '/invoices', label: 'Invoices' },
    ],
  },
  { title: 'Legal', links: legalLinks },
]

export function LandingFooter() {
  return (
    <footer className={styles.footer}>
      <div className={styles.top}>
        <div className={styles.lead}>
          <Logo on="light" height={28} />
          <p className={`serif ${styles.tagline}`}>Return or credit payments that arrive without a customer number.</p>
        </div>
        <nav className={styles.columns} aria-label="Footer">
          {columns.map((c) => (
            <div key={c.title}>
              <p className={styles.colTitle}>{c.title}</p>
              <ul role="list">
                {c.links.map((l) => (
                  <li key={l.href}>
                    <Link href={l.href}>
                      {l.label}
                      {'soon' in l && l.soon && <>&nbsp;<SoonPill /></>}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <div>
            <p className={styles.colTitle}>Project</p>
            <ul role="list">
              <li>
                <a href="https://github.com/KayProject/rossby" target="_blank" rel="noopener noreferrer">
                  Source code
                </a>
              </li>
            </ul>
          </div>
        </nav>
      </div>

      <div className={styles.bottom}>
        <p className={styles.legal}>
          <span>&copy; <Year /> NAMITE STUDIOS</span>
          <Link href="/legal/privacy">Privacy policy</Link>
          <Link href="/legal/cookies">Cookie policy</Link>
        </p>
        <a href="#top" className={styles.up}>
          Back to the top <ArrowUp size={14} weight="bold" aria-hidden="true" />
        </a>
      </div>
      <div className={styles.watermark} aria-hidden="true">
        <Logo variant="icon" on="light" height={360} />
      </div>
    </footer>
  )
}
