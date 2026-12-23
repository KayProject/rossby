import type { ReactNode } from 'react'
import { ArrowUpRight } from '@phosphor-icons/react/dist/ssr'
import styles from './app.module.css'

const BASE = 'https://stellar.expert/explorer/testnet'

export const explorerUrl = {
  tx: (hash: string) => `${BASE}/tx/${encodeURIComponent(hash)}`,
  account: (address: string) => `${BASE}/account/${encodeURIComponent(address)}`,
  contract: (address: string) => `${BASE}/contract/${encodeURIComponent(address)}`,
}

// A link to the public record of a transaction, account or contract. Opens in a new tab.
export function ExplorerLink({ tx, account, contract, children = 'View on explorer' }: { tx?: string; account?: string; contract?: string; children?: ReactNode }) {
  const href = tx ? explorerUrl.tx(tx) : contract ? explorerUrl.contract(contract) : account ? explorerUrl.account(account) : null
  if (!href) return null
  return (
    <a className={styles.explorer} href={href} target="_blank" rel="noopener noreferrer">
      <span>{children}</span>
      <ArrowUpRight size={14} weight="bold" aria-hidden="true" />
      <span className="visually-hidden">(opens in a new tab)</span>
    </a>
  )
}
