import type { DepositState } from '@/lib/types'
import { stateWords } from './format'
import styles from './app.module.css'

const tones: Record<DepositState, string> = {
  seen: styles.progress,
  receipted: styles.progress,
  sweeping: styles.progress,
  swept: styles.done,
  parked: styles.waiting,
  claimed: styles.progress,
  challenged: styles.failed,
  refunded: styles.done,
  credited: styles.done,
}

// The word always carries the state; colour only reinforces it.
export function StatePill({ state }: { state: DepositState }) {
  return <span className={`${styles.state} ${tones[state]}`}><span className="visually-hidden">Status: </span>{stateWords[state]}</span>
}
