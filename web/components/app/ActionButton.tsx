'use client'

import { useState, type ReactNode } from 'react'
import { PillButton, type PillVariant } from '@/components/kit/PillButton'
import type { ActionRequest } from '@/lib/types'
import { announce } from './Announcer'
import { ConfirmDialog } from './ConfirmDialog'
import styles from './app.module.css'

export async function postJson<T>(url: string, body: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  } catch {
    throw new Error('The server cannot be reached. Check the connection and try again.')
  }
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new Error(data?.error ?? 'That did not go through. Try again in a moment.')
  return data as T
}

// Sends one JSON request and says what is happening. `url` defaults to the demo actions route.
export function ActionButton<T = unknown>({ request, url = '/api/actions', idle, busy, label, variant = 'solid', disabled, confirm, onDone }: {
  request: ActionRequest | Record<string, unknown>
  url?: string
  idle: string
  busy: string
  /** Full accessible name when `idle` alone is not enough. Starts with `idle`. */
  label?: string
  variant?: PillVariant
  disabled?: boolean
  confirm?: { title: string; body: ReactNode }
  onDone?: (result: T) => void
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
      onDone?.(await postJson<T>(url, url === '/api/actions' ? { ...request, as: 'demo' } : request))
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
