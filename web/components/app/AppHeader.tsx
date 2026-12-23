'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Logo } from '@/components/brand/Logo'
import styles from './app.module.css'

const tabs = [
  { href: '/operator', label: 'Operator', also: '/deposits' },
  { href: '/claim', label: 'Claim' },
  { href: '/custodian', label: 'Exchanges' },
  { href: '/invoices', label: 'Invoices' },
]

// The bar on every app screen. `simple` drops the tabs for a page someone opens from a link.
export function AppHeader({ simple = false }: { simple?: boolean }) {
  const path = usePathname() ?? ''
  const at = (href: string) => (path === href ? 'page' : undefined)
  const under = (href?: string) => !!href && (path === href || path.startsWith(`${href}/`))
  return (
    <header className={styles.header}>
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>
      <div className={styles.headerInner}>
        <Link href="/" className={styles.brand} aria-label="Rossby home">
          <Logo height={26} />
        </Link>
        {!simple && (
          <nav aria-label="Screens" className={styles.tabs}>
            {tabs.map((t) => (
              <Link key={t.href} href={t.href} className={styles.tab} aria-current={at(t.href) ?? (under(t.href) || under(t.also) ? 'true' : undefined)}>
                {t.label}
              </Link>
            ))}
          </nav>
        )}
        <span className={styles.network}>Stellar testnet</span>
      </div>
    </header>
  )
}
