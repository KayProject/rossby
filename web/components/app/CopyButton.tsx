'use client'

import { useEffect, useState } from 'react'
import { Check, Copy } from '@phosphor-icons/react'
import styles from './app.module.css'

export function CopyButton({ value, label, compact = false }: { value: string; label: string; compact?: boolean }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  useEffect(() => {
    if (state === 'idle') return
    const timer = setTimeout(() => setState('idle'), 1600)
    return () => clearTimeout(timer)
  }, [state])
  const copy = () =>
    navigator.clipboard
      .writeText(value)
      .then(() => setState('copied'))
      .catch(() => setState('failed'))
  const word = state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy failed' : 'Copy'
  return (
    <button type="button" className={`${styles.copy} ${compact ? styles.compact : ''}`} onClick={copy} aria-label={state === 'idle' ? label : word}>
      {state === 'copied' ? <Check size={16} weight="bold" aria-hidden="true" /> : <Copy size={16} weight="fill" aria-hidden="true" />}
      {!compact && <span>{word}</span>}
    </button>
  )
}
