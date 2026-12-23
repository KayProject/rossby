'use client'

import { useEffect, useState } from 'react'
import { Check, Copy } from '@phosphor-icons/react'
import { announce } from './Announcer'
import styles from './app.module.css'

// Browsers hide the clipboard from pages opened over plain http, so those copy through a selected text box.
async function copyText(text: string) {
  if (navigator.clipboard) return navigator.clipboard.writeText(text)
  const focused = document.activeElement as HTMLElement | null
  const box = document.createElement('textarea')
  box.value = text
  box.readOnly = true
  box.className = 'visually-hidden'
  document.body.append(box)
  box.select()
  const copied = document.execCommand('copy')
  box.remove()
  focused?.focus()
  if (!copied) throw new Error('copy refused')
}

export function CopyButton({ value, label, compact = false }: { value: string; label: string; compact?: boolean }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  useEffect(() => {
    if (state === 'idle') return
    const timer = setTimeout(() => setState('idle'), 1600)
    return () => clearTimeout(timer)
  }, [state])
  const copy = () =>
    copyText(value)
      .then(() => {
        setState('copied')
        announce(`${label.replace(/^Copy/, 'Copied')}.`)
      })
      .catch(() => {
        setState('failed')
        announce('Copy failed. Select the text and copy it by hand.', true)
      })
  const word = state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy failed' : 'Copy'
  return (
    <button type="button" className={`${styles.copy} ${compact ? styles.compact : ''}`} onClick={copy} aria-label={label}>
      {state === 'copied' ? <Check size={16} weight="bold" aria-hidden="true" /> : <Copy size={16} weight="fill" aria-hidden="true" />}
      {!compact && <span>{word}</span>}
    </button>
  )
}
