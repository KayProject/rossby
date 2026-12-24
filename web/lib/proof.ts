import { createHmac, timingSafeEqual } from 'node:crypto'
import { Account, BASE_FEE, Keypair, Networks, Operation, Transaction, TransactionBuilder } from '@stellar/stellar-sdk'

// How a wallet shows that it holds the account a payment came from. It signs a transaction this server made and signed first,
// with sequence number 0, so the network can never run it.
export type ProvenAction = 'approve' | 'challenge'
export type Proof = { account: string; action: ProvenAction; deposit: string }

const NAMES: Record<ProvenAction, string> = { approve: 'Rossby: approve refund', challenge: 'Rossby: hold refund' }
const SECONDS = 300

export function makeProof(server: Keypair, { account, action, deposit }: Proof): string {
  const tx = new TransactionBuilder(new Account(server.publicKey(), '-1'), { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.manageData({ source: account, name: NAMES[action], value: deposit })).setTimeout(SECONDS).build()
  tx.sign(server)
  return tx.toXDR()
}

const signedBy = (tx: Transaction, key: Keypair) => tx.signatures.some((s) => {
  try {
    return key.verify(tx.hash(), s.signature)
  } catch {
    return false
  }
})

/** What a signed proof says, or null when it is not one this server made, is out of date, or lacks the account's own signature. */
export function readProof(xdr: string, server: Keypair, now = Date.now() / 1000): Proof | null {
  try {
    const tx = TransactionBuilder.fromXDR(xdr, Networks.TESTNET)
    if (!(tx instanceof Transaction) || tx.source !== server.publicKey() || tx.sequence !== '0' || tx.operations.length !== 1) return null
    const [op] = tx.operations
    if (op.type !== 'manageData' || !op.source || !op.value || !(Number(tx.timeBounds?.maxTime) > now)) return null
    const action = (Object.keys(NAMES) as ProvenAction[]).find((a) => NAMES[a] === op.name)
    if (!action || !signedBy(tx, server) || !signedBy(tx, Keypair.fromPublicKey(op.source))) return null
    return { account: op.source, action, deposit: Buffer.from(op.value).toString() }
  } catch {
    return null
  }
}

/** The number of the `n`th invoice an account makes. Only the server's key can work it out, and it always comes out the same. */
export const invoiceNumber = (server: Keypair, wallet: string, n: number) =>
  String(1_000_000_000 + createHmac('sha256', server.rawSecretKey()).update(`invoice ${n} of ${wallet}`).digest().readUIntBE(0, 6) % 9_000_000_000)

/** The key that lets whoever created an invoice cancel it. */
export const cancelKey = (server: Keypair, invoice: string) => createHmac('sha256', server.rawSecretKey()).update(`cancel invoice ${invoice}`).digest('hex')

export function isCancelKey(server: Keypair, invoice: string, key: string): boolean {
  return timingSafeEqual(Buffer.from(cancelKey(server, invoice)), Buffer.from(key))
}
