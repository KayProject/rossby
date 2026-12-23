'use client'

import { useEffect, useState } from 'react'
import { Check, X } from '@phosphor-icons/react'
import { PillButton } from '@/components/kit/PillButton'
import type { Deposit, Overview } from '@/lib/types'
import { useSay } from './Announcer'
import { ExplorerLink } from './Explorer'
import { formatAmount } from './format'
import { checkOriginalPayment, type PaymentCheck } from './horizon'
import { ShortId } from './ShortId'
import styles from './app.module.css'

function Row({ name, ok, record, ledger, note }: { name: string; ok: boolean; record: React.ReactNode; ledger: React.ReactNode; note?: string }) {
  return (
    <li className={styles.checkRow}>
      <span className={ok ? styles.checkOk : styles.checkBad}>
        {ok ? <Check size={16} weight="bold" aria-hidden="true" /> : <X size={16} weight="bold" aria-hidden="true" />}
      </span>
      <span>
        <strong>
          {name} {ok ? 'matches' : 'does not match'}
        </strong>
        {ok ? <span>{ledger}</span> : <span>Record: {record}. Original payment: {ledger}.</span>}
        {note && <span>{note}</span>}
      </span>
    </li>
  )
}

// Reads the original payment from Horizon in the browser and sets it beside the record.
export function OriginalPaymentCheck({ deposit, overview, onResult, level = 2 }: { deposit: Deposit; overview: Overview; level?: 2 | 3; onResult?: (r: PaymentCheck['result']) => void }) {
  const [check, setCheck] = useState<PaymentCheck | null>(null)
  const [attempt, setAttempt] = useState(0)
  // Polling hands over new objects each time; only these values change the answer.
  const key = [deposit.id, deposit.originalTx, deposit.route, deposit.sender, deposit.amount, deposit.token, overview.collector, overview.intake, attempt].join()

  useEffect(() => {
    const stop = new AbortController()
    setCheck(null)
    const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(15000)])
    checkOriginalPayment(deposit, overview, signal).then((r) => {
      if (stop.signal.aborted) return
      setCheck(r)
      onResult?.(r.result)
    })
    return () => stop.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` holds every value that matters
  }, [key])

  const heading = !check
    ? 'Checking the original payment'
    : check.result === 'match'
      ? 'The record matches the original payment'
      : check.result === 'mismatch'
        ? 'The record does not match the original payment'
        : 'Could not check the original payment'

  // A screen that takes the result shows its own warning for a mismatch.
  useSay(check && !(onResult && check.result === 'mismatch') ? `${heading}.` : '')
  const Title = level === 3 ? 'h3' : 'h2'

  return (
    <section className={styles.card}>
      <Title className={`${styles.cardTitle} ${check?.result === 'mismatch' ? styles.failed : ''}`}>{heading}</Title>
      <p className={styles.cardLead}>
        {!check && 'Reading it from the public Stellar record.'}
        {check?.result === 'unchecked' && check.why}
        {check?.result === 'mismatch' && !check.transfer && check.why}
        {check && 'sender' in check && 'Your browser read the payment straight from the public Stellar record.'}
      </p>
      {check && 'sender' in check && (
        <ul role="list" className={styles.checks}>
          <Row
            name="Sender"
            ok={check.sender}
            record={<ShortId value={deposit.sender} />}
            ledger={check.transfer.from ? <ShortId value={check.transfer.from} /> : 'not named'}
          />
          <Row
            name="Amount"
            ok={check.amount}
            record={`${formatAmount(deposit.amount)} ${deposit.token}`}
            ledger={`${formatAmount(check.transfer.amount)} ${check.transfer.code}`}
            note={check.part ? `This record is ${formatAmount(deposit.amount)} of it. The payment was split because it was more than the invoice asked for.` : undefined}
          />
          <Row
            name="Token"
            ok={check.token}
            record={deposit.token}
            ledger={check.transfer.issuer ? <>{check.transfer.code} from <ShortId value={check.transfer.issuer} /></> : check.transfer.code}
          />
        </ul>
      )}
      <div className={styles.cardFoot}>
        <ExplorerLink tx={deposit.originalTx}>Original transaction</ExplorerLink>
        {check?.result === 'unchecked' && (
          <PillButton variant="ghost" chip={false} onClick={() => setAttempt((n) => n + 1)}>
            Check again
          </PillButton>
        )}
      </div>
    </section>
  )
}
