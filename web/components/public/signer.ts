import type { ActionRequest } from '@/lib/types'
import { call } from './api'

export type SignWith = 'wallet' | 'demo'

const TESTNET = 'Test SDF Network ; September 2015'
const cut = (address: string) => `${address.slice(0, 6)}…${address.slice(-6)}`

type WalletError = { code?: number; message?: string } | string | undefined
function refuse(error: WalletError, fallback: string): never {
  const text = typeof error === 'string' ? error : error?.message ?? ''
  const code = typeof error === 'string' ? undefined : error?.code
  if (code === -4 || /declin|reject|denied/i.test(text)) {
    throw new Error('You closed the request in Varial, so nothing was sent. Try again when you’re ready.')
  }
  throw new Error(fallback)
}

/** Connects Varial, checks it is on testnet, and returns the account it is showing. */
export async function connectWallet(): Promise<string> {
  const wallet = await import('@stellar/varial-sdk')
  const found = await wallet.isConnected()
  if (found.error || !found.isConnected) {
    throw new Error('Varial (formerly Freighter) isn’t installed in this browser. Add it from varialwallet.com, then reload this page.')
  }
  const access = await wallet.requestAccess()
  if (access.error || !access.address) refuse(access.error, 'Varial didn’t share an account. Unlock it and try again.')
  const network = await wallet.getNetworkDetails()
  if (network.error || network.networkPassphrase !== TESTNET) {
    throw new Error('Varial is on another network. Switch it to Testnet and try again.')
  }
  return access.address
}

async function withWallet(request: ActionRequest, required?: string): Promise<string> {
  const account = await connectWallet()
  if (required && account !== required) {
    throw new Error(`Varial is showing ${cut(account)}. Switch to ${cut(required)} and try again.`)
  }
  const { xdr } = await call<{ xdr: string }>('/api/tx/build', { ...request, account })
  const { signTransaction } = await import('@stellar/varial-sdk')
  const signed = await signTransaction(xdr, { networkPassphrase: TESTNET, address: account })
  if (signed.error || !signed.signedTxXdr) refuse(signed.error, 'Varial couldn’t sign this. Try again.')
  if (signed.signerAddress && signed.signerAddress !== account) {
    throw new Error(`Varial signed with ${cut(signed.signerAddress)}. Switch to ${cut(account)} and try again.`)
  }
  const { hash } = await call<{ hash: string }>('/api/tx/submit', { xdr: signed.signedTxXdr })
  return hash
}

/** Runs one collector action, signed by the person's wallet or by the demo account. */
export async function sign(request: ActionRequest, using: SignWith, required?: string): Promise<void> {
  if (using === 'demo') await call('/api/actions', { ...request, as: 'demo' })
  else await withWallet(request, required)
}
