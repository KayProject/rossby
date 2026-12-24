import Link from 'next/link'
import { Logo } from '@/components/brand/Logo'
import { PillLink } from '@/components/kit/PillButton'
import styles from './Nav.module.css'

// The bar on pages outside the app, apart from the landing page.
export function Nav() {
  return (
    <header className={`${styles.bar} ${styles.solid}`}>
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>
      <nav className={styles.inner} aria-label="Main">
        <Link href="/" className={styles.brand} aria-label="Rossby home">
          <Logo height={28} />
        </Link>
        <PillLink href="/operator">Open app</PillLink>
      </nav>
    </header>
  )
}
