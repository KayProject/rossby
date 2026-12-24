import type { ActionRequest } from '@/lib/types'
import { call } from './api'
import { signOnPhone } from './phone'
import { currentAccount, readBalance, refuse, walletVia } from './wallet'

const TESTNET = 'Test SDF Network ; September 2015'
const cut = (address: string) => `${address.slice(0, 6)}…${address.slice(-6)}`

// Asks the server to prepare a transaction, the wallet to sign it, and the server to send it.
async function withWallet(url: string, request: object, required?: string): Promise<string> {
  const account = await currentAccount()
  if (required && account !== required) {
    throw new Error(`Varial is showing ${cut(account)}. Switch to ${cut(required)} and try again.`)
  }
  const build = async () => (await call<{ xdr: string }>(url, { ...request, account })).xdr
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

/** Runs one step on a payment, signed by the person's wallet. */
export const sign = (request: ActionRequest, required?: string) => withWallet('/api/tx/build', request, required)

/** Pays from the person's wallet, and returns the transaction. */
export const pay = (payment: { token: string; amount: string; number?: string }) => withWallet('/api/tx/pay', payment)
