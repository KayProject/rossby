'use client'

import { useEffect, useRef, type ReactNode } from 'react'
import { announce } from './Announcer'
import styles from './app.module.css'

// A line about the whole screen. "problem" interrupts, "warn" is said politely, "info" is quiet.
export function Notice({ tone = 'info', title, children, action }: { tone?: 'info' | 'warn' | 'problem'; title?: string; children: ReactNode; action?: ReactNode }) {
  const words = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (tone === 'warn') announce(Array.from(words.current?.querySelectorAll('p') ?? [], (p) => p.textContent?.replace(/\.?$/, '.')).join(' '))
  }, [tone])
  return (
    <div role={tone === 'problem' ? 'alert' : undefined} className={`${styles.notice} ${tone === 'info' ? '' : styles[tone]}`}>
      <div ref={words}>
        {title && <p className={styles.noticeTitle}>{title}</p>}
        <p>{children}</p>
      </div>
      {action}
    </div>
  )
}

/** Grey rows that hold the place of a list while it loads. */
export function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className={styles.skeleton}>
      <span className="visually-hidden">Loading</span>
      {Array.from({ length: rows }, (_, i) => (
        <span key={i} aria-hidden="true" />
      ))}
    </div>
  )
}
