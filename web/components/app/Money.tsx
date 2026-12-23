import { formatAmount } from './format'
import styles from './app.module.css'

export function Money({ amount, token, className }: { amount: string; token: string; className?: string }) {
  return (
    <span className={[styles.money, className].filter(Boolean).join(' ')}>
      {formatAmount(amount)} <span className={styles.token}>{token}</span>
    </span>
  )
}
