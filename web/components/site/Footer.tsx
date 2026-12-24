import Link from 'next/link'
import { Logo } from '@/components/brand/Logo'
import { SoonPill } from './SoonPill'
import { Year } from './Year'
import styles from './Footer.module.css'

export type FooterLink = { href: string; label: string; soon?: boolean }

const product: FooterLink[] = [
  { href: '/operator', label: 'Operator' },
  { href: '/claim', label: 'Claim a payment' },
  { href: '/custodian', label: 'For exchanges' },
  { href: '/invoices', label: 'Invoices' },
]

export const legalLinks: FooterLink[] = [
  { href: '/legal/terms', label: 'Terms', soon: true },
  { href: '/legal/privacy', label: 'Privacy policy' },
  { href: '/legal/cookies', label: 'Cookie policy' },
]

function Column({ title, links }: { title: string; links: FooterLink[] }) {
  return (
    <div>
      <p className={styles.colTitle}>{title}</p>
      <ul role="list">
        {links.map((l) => (
          <li key={l.href}>
            {l.href.startsWith('/') ? (
              <Link href={l.href}>{l.label}{l.soon && <> <SoonPill /></>}</Link>
            ) : (
              <a href={l.href} target="_blank" rel="noopener noreferrer">
                {l.label}
              </a>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

// App screens use the plain footer. Legal pages pass `legal={legalLinks}` to add the link columns.
export function Footer({ legal, project }: { legal?: FooterLink[]; project?: FooterLink[] }) {
  const copyright = (
    <p className={styles.copyright}>
      &copy; <Year /> NAMITE STUDIOS
    </p>
  )
  if (!legal)
    return (
      <footer className={`${styles.footer} ${styles.plain}`}>
        <div className={styles.bottom}>{copyright}</div>
      </footer>
    )
  return (
    <footer className={styles.footer}>
      <div className={styles.top}>
        <div className={styles.lead}>
          <Logo height={32} />
          <p className={`serif ${styles.tagline}`}>Return or credit payments that arrive without a customer number.</p>
        </div>
        <nav className={styles.columns} aria-label="Footer">
          <Column title="Product" links={product} />
          <Column title="Legal" links={legal} />
          {project && <Column title="Project" links={project} />}
        </nav>
      </div>
      <div className={styles.bottom}>{copyright}</div>
    </footer>
  )
}
