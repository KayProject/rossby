'use client'

import { useSyncExternalStore } from 'react'
import { connectPhone, disconnectPhone, onPhoneEnd, OTHER_NETWORK, phoneReady, restorePhone } from './phone'

const TESTNET = 'Test SDF Network ; September 2015'
const HORIZON = 'https://horizon-testnet.stellar.org'
const FRIENDBOT = 'https://friendbot.stellar.org'

export type Via = 'extension' | 'phone'
export type Wallet = {
  via: Via | null
  address: string | null
  /** False when the wallet is showing another network. */
  testnet: boolean
  /** Test XLM held, '0' for an account with nothing in it, or null while unknown. */
  xlm: string | null
  /** Other tokens held, as "CODE:ISSUER" and amount. */
  tokens: Record<string, string>
}

const none: Wallet = { via: null, address: null, testnet: true, xlm: null, tokens: {} }
let now = none
const listeners = new Set<() => void>()
const set = (next: Partial<Wallet>) => {
  now = { ...now, ...next }
  listeners.forEach((f) => f())
}

// Remembers a phone connection, or that this site should leave the extension alone, across reloads.
const KEY = 'rossby-wallet'
function remember(value: 'phone' | 'off' | null) {
  try {
    if (value) localStorage.setItem(KEY, value)
    else localStorage.removeItem(KEY)
  } catch {}
}
function remembered() {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}

type WalletError = { code?: number; message?: string } | string | undefined
export function refuse(error: WalletError, fallback: string): never {
  const text = typeof error === 'string' ? error : error?.message ?? ''
  const code = typeof error === 'string' ? undefined : error?.code
  if (code === -4 || /declin|reject|denied/i.test(text)) {
    throw new Error('You closed the request in Varial. Nothing was sent.')
  }
  throw new Error(fallback)
}

/** Reads what the connected account holds. */
export async function readBalance() {
  const { address } = now
  if (!address) return
  const res = await fetch(`${HORIZON}/accounts/${address}`).catch(() => null)
  const body = res?.ok ? ((await res.json()) as { balances: { asset_type: string; asset_code?: string; asset_issuer?: string; balance: string }[] }) : null
  if (now.address !== address) return
  if (body) {
    set({
      xlm: body.balances.find((b) => b.asset_type === 'native')?.balance ?? '0',
      tokens: Object.fromEntries(body.balances.filter((b) => b.asset_code).map((b) => [`${b.asset_code}:${b.asset_issuer}`, b.balance])),
    })
  }
  else set({ xlm: res?.status === 404 ? '0' : null })
}

function show(via: Via, address: string, passphrase = TESTNET) {
  const testnet = passphrase === TESTNET
  if (via === now.via && address === now.address && testnet === now.testnet) return
  set({ via, address, testnet, xlm: null, tokens: {} })
  if (testnet) void readBalance()
}

let watcher: { stop(): void } | undefined
async function follow() {
  if (watcher) return
  const { WatchWalletChanges } = await import('@stellar/varial-sdk')
  if (watcher || now.via !== 'extension') return
  const w = new WatchWalletChanges(2000)
  watcher = w
  w.watch(({ address, networkPassphrase }) => {
    if (address && watcher === w) show('extension', address, networkPassphrase)
  })
}
function unfollow() {
  watcher?.stop()
  watcher = undefined
}

/** Connects the Varial extension, checks it is on testnet, and returns the account it is showing. */
export async function connectExtension(): Promise<string> {
  const sdk = await import('@stellar/varial-sdk')
  const found = await sdk.isConnected()
  if (found.error || !found.isConnected) {
    throw new Error('Varial isn’t installed in this browser. Add it from varialwallet.com, then reload.')
  }
  const access = await sdk.requestAccess()
  if (access.error || !access.address) refuse(access.error, 'Varial didn’t share an account. Unlock it and try again.')
  const network = await sdk.getNetworkDetails()
  if (network.error) refuse(network.error, 'Varial didn’t say which network it’s on. Try again.')
  remember(null)
  show('extension', access.address, network.networkPassphrase)
  void follow()
  if (network.networkPassphrase !== TESTNET) throw new Error(OTHER_NETWORK)
  return access.address
}

/** Connects Varial on a phone. `onLink` gets the link to scan or open, `onRetry` runs before each new try. */
export async function connectOnPhone(onLink: (uri: string) => void, onRetry?: () => void) {
  const address = await connectPhone(onLink, onRetry)
  unfollow()
  remember('phone')
  show('phone', address)
}

onPhoneEnd(() => {
  if (now.via !== 'phone') return
  remember(null)
  set(none)
})

/** Forgets the wallet on this page, and closes the connection when it is a phone. */
export async function disconnectWallet() {
  const { via } = now
  unfollow()
  remember(via === 'extension' ? 'off' : null)
  set(none)
  if (via === 'phone') await disconnectPhone()
}

export const walletVia = () => now.via

/** The connected account, read again from the extension in case it changed. */
export const currentAccount = async () => (now.via === 'phone' && now.address ? now.address : connectExtension())

// Picks up a wallet this site was already allowed to see, without opening anything.
let looked = false
async function look() {
  if (looked) return
  looked = true
  const last = remembered()
  if (last === 'off') return
  try {
    if (last === 'phone' && phoneReady()) {
      const address = await restorePhone()
      if (address && !now.address) return show('phone', address)
      if (!address) remember(null)
    }
    const sdk = await import('@stellar/varial-sdk')
    if (!(await sdk.isConnected()).isConnected || !(await sdk.isAllowed()).isAllowed) return
    const [{ address }, { networkPassphrase }] = await Promise.all([sdk.getAddress(), sdk.getNetworkDetails()])
    if (!address || now.address) return
    show('extension', address, networkPassphrase)
    void follow()
  } catch {}
}

/** Asks Stellar's test money service to fill an empty testnet account. */
export async function fundWallet() {
  if (!now.address || !now.testnet) throw new Error('Connect Varial on Testnet first.')
  const res = await fetch(`${FRIENDBOT}?addr=${encodeURIComponent(now.address)}`).catch(() => null)
  await readBalance()
  if (!res?.ok && !(Number(now.xlm) > 0)) throw new Error('The test money service didn’t answer. Try again in a minute.')
}

/** The connected testnet account, or null. */
export const useAccount = () => {
  const { address, testnet } = useWallet()
  return testnet ? address : null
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
