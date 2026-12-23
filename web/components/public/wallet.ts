'use client'

import { useSyncExternalStore } from 'react'

const TESTNET = 'Test SDF Network ; September 2015'
const HORIZON = 'https://horizon-testnet.stellar.org'
const FRIENDBOT = 'https://friendbot.stellar.org'

export type Wallet = {
  address: string | null
  /** False when the wallet is showing another network. */
  testnet: boolean
  /** Test XLM held, '0' for an account with nothing in it, or null while unknown. */
  xlm: string | null
}

const none: Wallet = { address: null, testnet: true, xlm: null }
let now = none
const listeners = new Set<() => void>()
const set = (next: Partial<Wallet>) => {
  now = { ...now, ...next }
  listeners.forEach((f) => f())
}

type WalletError = { code?: number; message?: string } | string | undefined
export function refuse(error: WalletError, fallback: string): never {
  const text = typeof error === 'string' ? error : error?.message ?? ''
  const code = typeof error === 'string' ? undefined : error?.code
  if (code === -4 || /declin|reject|denied/i.test(text)) {
    throw new Error('You closed the request in Varial, so nothing was sent. Try again when you’re ready.')
  }
  throw new Error(fallback)
}

/** Reads the connected account's test XLM. */
export async function readBalance() {
  const { address } = now
  if (!address) return
  const res = await fetch(`${HORIZON}/accounts/${address}`).catch(() => null)
  const body = res?.ok ? ((await res.json()) as { balances: { asset_type: string; balance: string }[] }) : null
  if (now.address !== address) return
  if (body) set({ xlm: body.balances.find((b) => b.asset_type === 'native')?.balance ?? '0' })
  else set({ xlm: res?.status === 404 ? '0' : null })
}

function show(address: string, passphrase: string) {
  const testnet = passphrase === TESTNET
  if (address === now.address && testnet === now.testnet) return
  set({ address, testnet, xlm: null })
  if (testnet) void readBalance()
}

let watching = false
async function follow() {
  if (watching) return
  watching = true
  const { WatchWalletChanges } = await import('@stellar/varial-sdk')
  new WatchWalletChanges(2000).watch(({ address, networkPassphrase }) => {
    if (address) show(address, networkPassphrase)
  })
}

/** Connects Varial, checks it is on testnet, and returns the account it is showing. */
export async function connectWallet(): Promise<string> {
  const sdk = await import('@stellar/varial-sdk')
  const found = await sdk.isConnected()
  if (found.error || !found.isConnected) {
    throw new Error('Varial isn’t installed in this browser. Add the extension from varialwallet.com, then reload this page.')
  }
  const access = await sdk.requestAccess()
  if (access.error || !access.address) refuse(access.error, 'Varial didn’t share an account. Unlock it and try again.')
  const network = await sdk.getNetworkDetails()
  if (network.error) refuse(network.error, 'Varial didn’t say which network it is on. Try again.')
  show(access.address, network.networkPassphrase)
  void follow()
  if (network.networkPassphrase !== TESTNET) throw new Error('Varial is on another network. In Varial, open Settings, then Network, and choose Testnet.')
  return access.address
}

// Picks up a wallet this site was already allowed to see, without opening anything.
let looked = false
async function look() {
  if (looked) return
  looked = true
  try {
    const sdk = await import('@stellar/varial-sdk')
    if (!(await sdk.isConnected()).isConnected || !(await sdk.isAllowed()).isAllowed) return
    const [{ address }, { networkPassphrase }] = await Promise.all([sdk.getAddress(), sdk.getNetworkDetails()])
    if (!address) return
    show(address, networkPassphrase)
    void follow()
  } catch {}
}

/** Asks Stellar's test money service to fill an empty testnet account. */
export async function fundWallet() {
  if (!now.address || !now.testnet) throw new Error('Connect Varial on Testnet first.')
  const res = await fetch(`${FRIENDBOT}?addr=${encodeURIComponent(now.address)}`).catch(() => null)
  await readBalance()
  if (!res?.ok && !(Number(now.xlm) > 0)) throw new Error('The test money service didn’t answer. Wait a minute and try again.')
}

export function useWallet(): Wallet {
  return useSyncExternalStore(
    (f) => {
      listeners.add(f)
      void look()
      return () => listeners.delete(f)
    },
    () => now,
    () => none,
  )
}
