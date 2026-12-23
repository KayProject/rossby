'use client'

import { useState } from 'react'
import { PillButton } from '@/components/kit/PillButton'
import { findHash } from './api'
import { Field } from './Field'
import s from './public.module.css'

// Takes a transaction hash, or an explorer link that contains one.
export function FindPayment({ onFind, initial = '', verb = 'Find my payment' }: { onFind: (hash: string) => void; initial?: string; verb?: string }) {
  const [text, setText] = useState(initial)
  const [error, setError] = useState<string | null>(null)
  return (
    <form
      noValidate
      className={s.form}
      onSubmit={(e) => {
        e.preventDefault()
        const hash = findHash(text)
        if (hash) {
          setError(null)
          onFind(hash)
          return
        }
        setError(text.trim() ? 'That isn’t a full transaction hash. It has 64 letters and digits.' : 'Paste the transaction hash first.')
        document.getElementById('payment-hash')?.focus()
      }}
    >
      <Field
        id="payment-hash"
        label="Transaction hash"
        aria-required
        hint="Your wallet or exchange shows it in the payment’s details. A link from a Stellar explorer works too."
        value={text}
        onChange={(e) => setText(e.target.value)}
        error={error}
        code
      />
      <div className={s.buttons}><PillButton type="submit">{verb}</PillButton></div>
    </form>
  )
}
