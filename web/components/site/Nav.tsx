'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { Logo } from '@/components/brand/Logo'
import { PillLink } from '@/components/kit/PillButton'
import styles from './Nav.module.css'

export type NavLink = { href: string; label: string }

// The landing page bar. Over a dark element with id="hero" it is clear with light type; past it, a glass bar.
export function Nav({
  links = [],
  overDark = false,
  action = { href: '/operator', label: 'Open the app' },
}: {
  links?: NavLink[]
  overDark?: boolean
  action?: NavLink
}) {
  const [solid, setSolid] = useState(!overDark)

  useEffect(() => {
    if (!overDark) return
    const hero = document.getElementById('hero')
    const update = () => setSolid(window.scrollY > (hero ? hero.offsetHeight - 80 : 40))
    update()
    window.addEventListener('scroll', update, { passive: true })
    return () => window.removeEventListener('scroll', update)
  }, [overDark])

  return (
    <header className={`${styles.bar} ${solid ? styles.solid : styles.onDark}`}>
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>
      <nav className={styles.inner} aria-label="Main">
        <Link href="/" className={styles.brand} aria-label="Rossby home">
          <Logo on={solid ? 'auto' : 'dark'} height={28} />
        </Link>
        {links.length > 0 && (
          <ul role="list" className={styles.links}>
            {links.map((l) => (
              <li key={l.href}>
                <a href={l.href} className={styles.link}>
                  {l.label}
                </a>
              </li>
            ))}
          </ul>
        )}
        <PillLink href={action.href}>{action.label}</PillLink>
      </nav>
    </header>
  )
}
