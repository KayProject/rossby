'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { PillButton } from '@/components/kit/PillButton'
import styles from './CookieNotice.module.css'

const KEY = 'rossby-cookie-notice'

// The site sets no cookies that need consent, so this is a notice. Closing it is remembered in this browser.
export function CookieNotice() {
  const [open, setOpen] = useState(false)
  const before = useRef<HTMLElement | null>(null)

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
    before.current?.focus()
    setOpen(false)
  }

  return (
    <aside
      data-bottom-notice
      onFocus={(e) => {
        // Where focus came from, to go back to once this is closed.
        if (!e.currentTarget.contains(e.relatedTarget)) before.current = e.relatedTarget as HTMLElement | null
      }}
      className={styles.notice}
      aria-label="Cookie notice"
    >
      <p>
        Rossby sets no tracking or advertising cookies. <Link href="/legal/cookies">Cookie policy</Link>
      </p>
      <PillButton chip={false} onClick={close}>
        Got it
      </PillButton>
    </aside>
  )
}
