'use client'

import { useEffect, useId, useRef, type ReactNode } from 'react'
import { PillButton } from '@/components/kit/PillButton'
import styles from './app.module.css'

// Asks before something that cannot be undone. Escape and Cancel both leave without doing it.
// Without `confirm` it is a notice with one button.
export function ConfirmDialog({ open, title, children, cancel = 'Cancel', confirm, onConfirm, onCancel }: {
  open: boolean
  title: string
  children: ReactNode
  cancel?: string
  confirm?: string
  onConfirm?: () => void
  onCancel: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    if (open && !ref.current?.open) ref.current?.showModal()
    if (!open && ref.current?.open) ref.current.close()
  }, [open])
  return (
    <dialog ref={ref} className={styles.dialog} aria-labelledby={id} aria-describedby={`${id}-body`} onCancel={onCancel} onClose={() => open && !ref.current?.open && onCancel()}>
      <h2 id={id} className={`serif ${styles.dialogTitle}`}>{title}</h2>
      <div id={`${id}-body`} className={styles.dialogBody}>{children}</div>
      <div className={styles.dialogActions}>
        <PillButton variant={confirm ? 'ghost' : 'solid'} chip={false} onClick={onCancel} autoFocus>
          {cancel}
        </PillButton>
        {confirm && (
          <PillButton chip={false} onClick={onConfirm}>
            {confirm}
          </PillButton>
        )}
      </div>
    </dialog>
  )
}
