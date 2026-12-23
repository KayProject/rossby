import { CopyButton } from './CopyButton'
import { shortId } from './format'
import styles from './app.module.css'

// An address, hash or deposit number, shortened. `copy` names what is copied and adds the button.
export function ShortId({ value, copy, head, tail }: { value: string; copy?: string; head?: number; tail?: number }) {
  return (
    <span className={styles.shortId}>
      <code title={value}>{shortId(value, head, tail)}</code>
      {copy && <CopyButton compact value={value} label={`Copy ${copy}`} />}
    </span>
  )
}
