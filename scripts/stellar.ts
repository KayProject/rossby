// Testnet helpers shared by the setup and demo scripts.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import {
  Address, BASE_FEE, Contract, FeeBumpTransaction, Keypair, Networks, Operation, Transaction, TransactionBuilder, hash, nativeToScVal, rpc, xdr,
} from '@stellar/stellar-sdk'

export const RPC_URL = process.env.STELLAR_RPC_URL ?? 'https://soroban-testnet.stellar.org'
export const PASSPHRASE = Networks.TESTNET
export const server = new rpc.Server(RPC_URL)

export const ROLES = ['admin', 'operator', 'intake', 'treasury', 'exchange', 'issuer'] as const
export type Role = (typeof ROLES)[number]
const KEY_FILE = '.demo/keys.json'

// Secret keys stay in .demo/, which git ignores.
export function loadKeys(): Record<Role, Keypair> {
  if (!existsSync(KEY_FILE)) {
    mkdirSync('.demo', { recursive: true })
    writeFileSync(KEY_FILE, JSON.stringify(Object.fromEntries(ROLES.map((r) => [r, Keypair.random().secret()])), null, 2), { mode: 0o600 })
  }
  const saved = JSON.parse(readFileSync(KEY_FILE, 'utf8')) as Record<Role, string>
  return Object.fromEntries(ROLES.map((r) => [r, Keypair.fromSecret(saved[r])])) as Record<Role, Keypair>
}

export const addr = (a: string) => new Address(a).toScVal()
export const i128 = (n: bigint) => nativeToScVal(n, { type: 'i128' })
export const u64 = (n: bigint) => nativeToScVal(n, { type: 'u64' })

// Signs and sends one transaction, then waits for its result. Contract calls are simulated first.
export async function send(signer: Keypair, ops: xdr.Operation | xdr.Operation[], build?: (b: TransactionBuilder) => void) {
  const list = Array.isArray(ops) ? ops : [ops]
  const account = await server.getAccount(signer.publicKey())
  const b = new TransactionBuilder(account, { fee: String(Number(BASE_FEE) * 100), networkPassphrase: PASSPHRASE }).setTimeout(60)
  list.forEach((o) => b.addOperation(o))
  build?.(b)
  let tx = b.build()
  if ((tx.operations as { type: string }[]).some((o) => o.type === 'invokeHostFunction')) tx = await server.prepareTransaction(tx)
  tx.sign(signer)
  return submit(tx)
}

async function submit(tx: Transaction | FeeBumpTransaction) {
  const sent = await server.sendTransaction(tx)
  if (sent.status !== 'PENDING') throw new Error(`transaction not accepted: ${sent.status} ${JSON.stringify(sent.errorResult ?? '')}`)
  const res = await server.pollTransaction(sent.hash, { attempts: 25, sleepStrategy: () => 2000 })
  if (res.status !== 'SUCCESS') throw new Error(`transaction ${sent.hash} ended ${res.status}`)
  return { hash: sent.hash, ledger: res.ledger, value: res.returnValue }
}

export const invoke = (signer: Keypair, contract: string, fn: string, ...args: xdr.ScVal[]) =>
  send(signer, new Contract(contract).call(fn, ...args) as xdr.Operation)

export const deployedAlready = async (contract: string) =>
  (await server.getLedgerEntries(new Contract(contract).getFootprint())).entries.length > 0

// Uploads contract code unless the network already has it. A transaction's own fee field stops at about 429 XLM and
// storage rent can exceed that on a full testnet, so the fee is paid by a fee-bump transaction, whose field is larger.
export async function uploadCode(signer: Keypair, wasm: Buffer) {
  const key = xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: hash(wasm) }))
  if ((await server.getLedgerEntries(key)).entries.length) return null
  const account = await server.getAccount(signer.publicKey())
  const plain = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(Operation.uploadContractWasm({ wasm })).setTimeout(120).build()
  const sim = await server.simulateTransaction(plain)
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error)
  const resourceFee = (BigInt(sim.minResourceFee) * 105n) / 100n
  console.log(`uploading code, network fee up to ${Number(resourceFee) / 1e7} XLM`)
  const data = sim.transactionData.setResourceFee(resourceFee.toString()).build()
  const t = (plain.toEnvelope() as any).value.tx
  const envelope = xdr.TransactionEnvelope.envelopeTypeTx(new xdr.TransactionV1Envelope({
    tx: new xdr.Transaction({
      sourceAccount: t.sourceAccount, fee: t.fee, seqNum: t.seqNum, cond: t.cond, memo: t.memo, operations: t.operations,
      ext: xdr.TransactionExt.sorobanData(data),
    }),
    signatures: [],
  }))
  const inner = new Transaction(envelope, PASSPHRASE)
  inner.sign(signer)
  const bump = TransactionBuilder.buildFeeBumpTransaction(signer, BASE_FEE, inner, PASSPHRASE)
  bump.sign(signer)
  return submit(bump)
}

export { Operation }
