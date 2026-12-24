'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { Logo } from '@/components/brand/Logo'
import styles from './LandingNav.module.css'

const links = [
  { href: '#how', label: 'How it works' },
  { href: '#ledger', label: 'Receipts' },
  { href: '#builders', label: 'Who it’s for' },
  { href: '#faq', label: 'FAQ' },
]

// Over the dark hero the bar is clear with light type; past it, a paper glass bar.
export function LandingNav() {
  const [scrolled, setScrolled] = useState(false)

  useEffect(() => {
    const hero = document.getElementById('hero')
    const update = () => setScrolled(window.scrollY > (hero ? hero.offsetHeight - 80 : 40))
    update()
    window.addEventListener('scroll', update, { passive: true })
    return () => window.removeEventListener('scroll', update)
  }, [])

  return (
    <header className={`${styles.bar} ${scrolled ? styles.solid : styles.onDark}`}>
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>
      <nav className={styles.inner} aria-label="Main">
        <Link href="/" className={styles.brand} aria-label="Rossby home">
          <Logo on={scrolled ? 'light' : 'dark'} height={26} />
        </Link>
        <ul role="list" className={styles.links}>
          {links.map((l) => (
            <li key={l.href}>
              <a href={l.href} className={styles.link}>
                {l.label}
              </a>
            </li>
          ))}
        </ul>
        <Link href="/operator" className={`btn btn-sm ${scrolled ? 'btn-accent' : 'btn-light'}`}>
          Open app
        </Link>
      </nav>
    </header>
  )
}
