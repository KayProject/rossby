'use client'

import { useState, type ReactNode } from 'react'
import { PillButton, type PillVariant } from '@/components/kit/PillButton'
import { announce } from './Announcer'
import { ConfirmDialog } from './ConfirmDialog'
import styles from './app.module.css'

// Does one thing and says what is happening.
export function ActionButton({ run: work, idle, busy, label, variant = 'solid', disabled, confirm, onDone, waiting }: {
  run: () => Promise<unknown>
  idle: string
  busy: string
  /** Full accessible name when `idle` alone is not enough. Starts with `idle`. */
  label?: string
  variant?: PillVariant
  disabled?: boolean
  confirm?: { title: string; body: ReactNode }
  onDone?: () => void
  /** Shown while it runs. */
  waiting?: ReactNode
}) {
  const [working, setWorking] = useState(false)
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = async () => {
    setAsking(false)
    setWorking(true)
    setError(null)
    announce(`${busy}.`)
    try {
      await work()
      onDone?.()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setWorking(false)
    }
  }
  return (
    <span className={styles.actionWrap}>
      <PillButton variant={variant} chip={false} disabled={disabled} busy={working} aria-busy={working} aria-label={working ? undefined : label} onClick={() => (confirm ? setAsking(true) : run())}>
        {working ? busy : idle}
      </PillButton>
      {working && waiting}
      {error && (
        <span role="alert" className={styles.actionError}>
          {error}
        </span>
      )}
      {confirm && (
        <ConfirmDialog open={asking} title={confirm.title} confirm={idle} onConfirm={run} onCancel={() => setAsking(false)}>
          {confirm.body}
        </ConfirmDialog>
      )}
    </span>
  )
}
