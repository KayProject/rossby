import type { InputHTMLAttributes } from 'react'
import s from './public.module.css'

// A labelled text field with its hint and error tied to it.
export function Field({ id, label, hint, error, code, ...input }: InputHTMLAttributes<HTMLInputElement> & { id: string; label: string; hint?: string; error?: string | null; code?: boolean }) {
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined
  return (
    <div className={s.field}>
      <label htmlFor={id}>{label}</label>
      {hint && <p id={`${id}-hint`} className={s.hint}>{hint}</p>}
      <input
        id={id}
        type="text"
        autoComplete="off"
        spellCheck={false}
        autoCapitalize="none"
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={code ? s.code : undefined}
        {...input}
      />
      <p id={`${id}-error`} role="alert" className={s.fieldError}>{error}</p>
    </div>
  )
}
