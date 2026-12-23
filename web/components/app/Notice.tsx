import type { ReactNode } from 'react'
import styles from './app.module.css'

// A line about the whole screen. "problem" is announced and coloured; "info" is quiet.
export function Notice({ tone = 'info', title, children, action }: { tone?: 'info' | 'warn' | 'problem'; title?: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div role={tone === 'problem' ? 'alert' : 'status'} className={`${styles.notice} ${tone === 'info' ? '' : styles[tone]}`}>
      <div>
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
    <div className={styles.skeleton} role="status">
      <span className="visually-hidden">Loading</span>
      {Array.from({ length: rows }, (_, i) => (
        <span key={i} aria-hidden="true" />
      ))}
    </div>
  )
}
