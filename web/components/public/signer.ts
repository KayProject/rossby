import type { ActionRequest } from '@/lib/types'
import { call } from './api'
import { signOnPhone } from './phone'
import { currentAccount, readBalance, refuse, walletVia } from './wallet'

export type SignWith = 'wallet' | 'demo'

const TESTNET = 'Test SDF Network ; September 2015'
const cut = (address: string) => `${address.slice(0, 6)}…${address.slice(-6)}`

async function withWallet(request: ActionRequest, required?: string): Promise<string> {
  const account = await currentAccount()
  if (required && account !== required) {
    throw new Error(`Varial is showing ${cut(account)}. Switch to ${cut(required)} and try again.`)
  }
  const build = async () => (await call<{ xdr: string }>('/api/tx/build', { ...request, account })).xdr
  const signed = walletVia() === 'phone' ? await signOnPhone(build) : await withExtension(await build(), account)
  const { hash } = await call<{ hash: string }>('/api/tx/submit', { xdr: signed })
  void readBalance()
  return hash
}

async function withExtension(xdr: string, account: string): Promise<string> {
  const { signTransaction } = await import('@stellar/varial-sdk')
  const signed = await signTransaction(xdr, { networkPassphrase: TESTNET, address: account })
  if (signed.error || !signed.signedTxXdr) refuse(signed.error, 'Varial couldn’t sign this. Try again.')
  if (signed.signerAddress && signed.signerAddress !== account) {
    throw new Error(`Varial signed with ${cut(signed.signerAddress)}. Switch to ${cut(account)} and try again.`)
  }
  return signed.signedTxXdr
}

/** Runs one collector action, signed by the person's wallet or by the demo account. */
export async function sign(request: ActionRequest, using: SignWith, required?: string): Promise<void> {
  if (using === 'demo') await call('/api/actions', { ...request, as: 'demo' })
  else await withWallet(request, required)
}
