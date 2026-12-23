'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { PillButton } from '@/components/kit/PillButton'
import styles from './CookieNotice.module.css'

const KEY = 'rossby-cookie-notice'

// The site sets no cookies that need consent, so this is a notice. Closing it is remembered in this browser.
export function CookieNotice() {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    try {
      setOpen(localStorage.getItem(KEY) !== 'closed')
    } catch {
      setOpen(true)
    }
  }, [])

  if (!open) return null
  const close = () => {
    try {
      localStorage.setItem(KEY, 'closed')
    } catch {}
    setOpen(false)
  }

  return (
    <aside className={styles.notice} aria-label="Cookie notice">
      <p>
        Rossby sets no tracking or advertising cookies. <Link href="/legal/cookies">Cookie policy</Link>
      </p>
      <PillButton chip={false} onClick={close}>
        Got it
      </PillButton>
    </aside>
  )
}
