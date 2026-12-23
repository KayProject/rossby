import { CopyButton } from './CopyButton'
import { shortId, spokenEnd, spokenId } from './format'
import styles from './app.module.css'

// An address, hash or deposit number, shortened. `copy` names what is copied and adds the button.
export function ShortId({ value, copy, head, tail }: { value: string; copy?: string; head?: number; tail?: number }) {
  return (
    <span className={styles.shortId}>
      <code title={value} aria-hidden="true">{shortId(value, head, tail)}</code>
      <span className="visually-hidden">{spokenId(value, head, tail)}</span>
      {copy && <CopyButton compact value={value} label={`Copy ${copy}, ending ${spokenEnd(value, tail)}`} />}
    </span>
  )
}
