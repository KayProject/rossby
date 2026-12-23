'use client'

import { useEffect, useState } from 'react'
import { day, timeLeft, timeLeftWords } from './format'
import styles from './app.module.css'

/** The current time, updated each second while `on`. */
export function useNow(on = true): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!on) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [on])
  return now
}

// "before 1:09" until the moment comes, then `after`.
export function Countdown({ to, before, after }: { to: string; before: string; after: string }) {
  const end = Date.parse(to)
  const now = useNow()
  if (now >= end) return <span>{after}</span>
  return (
    <time dateTime={to} title={day(to)} className={styles.countdown} suppressHydrationWarning>
      {before} <strong aria-hidden="true" suppressHydrationWarning>{timeLeft(end - now)}</strong>
      <span className="visually-hidden" suppressHydrationWarning>{timeLeftWords(end - now)}</span>
    </time>
  )
}
