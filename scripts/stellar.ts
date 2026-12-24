// Testnet helpers shared by the scripts: keys, signing, one queue per account and a spending limit.
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  Account, Address, BASE_FEE, Contract, FeeBumpTransaction, Keypair, Networks, Operation, SorobanDataBuilder, Transaction, TransactionBuilder,
  hash, nativeToScVal, rpc, xdr,
} from '@stellar/stellar-sdk'

export const ROOT = join(import.meta.dirname, '..')
export const RPC_URL = process.env.STELLAR_RPC_URL ?? 'https://soroban-testnet.stellar.org'
export const HORIZON_URL = process.env.STELLAR_HORIZON_URL ?? 'https://horizon-testnet.stellar.org'
export const PASSPHRASE = Networks.TESTNET
export const server = new rpc.Server(RPC_URL, { allowHttp: RPC_URL.startsWith('http://') })

export const ROLES = ['admin', 'operator', 'intake', 'treasury', 'exchange', 'issuer', 'payer', 'custodian', 'voucher'] as const
export type Role = (typeof ROLES)[number]
const KEY_DIR = join(ROOT, '.rossby')
const KEY_FILE = join(KEY_DIR, 'keys.json')

const readSecrets = () => JSON.parse(readFileSync(KEY_FILE, 'utf8')) as Record<string, string>

// Adds a key for each role that has none. Saved keys are kept, and the previous file is backed up first.
function addMissingKeys() {
  mkdirSync(KEY_DIR, { recursive: true })
  const lock = `${KEY_FILE}.lock`
  let handle: number
  try {
    handle = openSync(lock, 'wx', 0o600)
  } catch {
    throw new Error(`another process is writing the key file; if none is running, delete ${lock}`)
  }
  try {
    const saved = existsSync(KEY_FILE) ? readSecrets() : {}
    if (existsSync(KEY_FILE)) copyFileSync(KEY_FILE, join(KEY_DIR, `keys.backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`))
    for (const role of ROLES) saved[role] ??= Keypair.random().secret()
    writeFileSync(`${KEY_FILE}.next`, JSON.stringify(saved, null, 2), { mode: 0o600 })
    renameSync(`${KEY_FILE}.next`, KEY_FILE)
  } finally {
    closeSync(handle)
    unlinkSync(lock)
  }
}

// Secret keys stay in .rossby/, which git ignores.
export function loadKeys(): Record<Role, Keypair> {
  if (!existsSync(KEY_FILE) || ROLES.some((r) => !readSecrets()[r])) addMissingKeys()
  const saved = readSecrets()
  return Object.fromEntries(ROLES.map((r) => [r, Keypair.fromSecret(saved[r])])) as Record<Role, Keypair>
}

export const addr = (a: string) => new Address(a).toScVal()
export const i128 = (n: bigint) => nativeToScVal(n, { type: 'i128' })
export const u64 = (n: bigint) => nativeToScVal(n, { type: 'u64' })
export const u32 = (n: number) => nativeToScVal(n, { type: 'u32' })
export const bool = (b: boolean) => nativeToScVal(b)
export const bytes = (hex: string) => nativeToScVal(Buffer.from(hex, 'hex'), { type: 'bytes' })

// Deposit id: the hash of the network's event id.
export const depositId = (eventId: string) => Buffer.from(hash(Buffer.from(eventId))).toString('hex')

const XLM = 10_000_000n
export const xlm = (stroops: bigint) => (Number(stroops) / 1e7).toFixed(4)

// Stops the process from promising the network more than its limit. Unused fee is given back after each transaction.
export const budget = {
  limit: BigInt(Math.round(Number(process.env.ROSSBY_MAX_XLM ?? 100) * 1e7)),
  charged: 0n,
  reserved: 0n,
  allow(maxXlm: number) {
    if (!(maxXlm > 0)) throw new Error('the fee limit must be above zero')
    this.limit = BigInt(Math.round(maxXlm * 1e7))
  },
  reserve(fee: bigint) {
    if (this.charged + this.reserved + fee > this.limit)
      throw new Error(`fee limit reached: this needs up to ${xlm(fee)} XLM, ${xlm(this.charged + this.reserved)} of ${xlm(this.limit)} is already used`)
    this.reserved += fee
  },
}

// An account can only have one transaction in flight, so its work runs in order.
const queues = new Map<string, Promise<unknown>>()
export function inTurn<T>(account: string, work: () => Promise<T>): Promise<T> {
  const next = (queues.get(account) ?? Promise.resolve()).then(work, work)
  queues.set(account, next.catch(() => {}))
  return next
}

const lastSequence = new Map<string, bigint>()
async function loadAccount(id: string) {
  const found = await server.getAccount(id)
  const [seen, sent] = [BigInt(found.sequenceNumber()), lastSequence.get(id) ?? 0n]
  return new Account(id, (seen > sent ? seen : sent).toString())
}

export type Sent = { hash: string; ledger: number; at: string; value?: xdr.ScVal; fee: bigint; ok: boolean }

export class ContractRefusal extends Error {
  code: number | null
  constructor(message: string) {
    super(message)
    this.code = refusalCode(message)
  }
}
export const refusalCode = (message: string) => {
  const found = /Error\(Contract, #(\d+)\)/.exec(message)
  return found ? Number(found[1]) : null
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

// The network can drop a transaction it has accepted. The same signed transaction can only run once, so it is sent again while waiting.
async function confirm(tx: Transaction | FeeBumpTransaction, hash: string) {
  for (let i = 1; ; i++) {
    await sleep(1500)
    // One failed read is not an answer, so it is read again.
    const res = await server.getTransaction(hash).catch((e) => {
      if (i >= 90) throw e
    })
    if (res && (res.status !== 'NOT_FOUND' || i >= 90)) return res
    if (i % 5 === 0) await server.sendTransaction(tx).catch(() => {})
  }
}

async function submit(source: string, sequence: string, tx: Transaction | FeeBumpTransaction, allowFailure = false): Promise<Sent> {
  const fee = BigInt(tx.fee)
  budget.reserve(fee)
  let charged = 0n
  try {
    let sent = await server.sendTransaction(tx)
    for (let i = 0; sent.status === 'TRY_AGAIN_LATER' && i < 8; i++) {
      await sleep(3000)
      sent = await server.sendTransaction(tx)
    }
    if (sent.status !== 'PENDING' && sent.status !== 'DUPLICATE')
      throw new Error(`transaction not accepted: ${sent.status} ${sent.errorResult ? sent.errorResult.toXDR('base64') : ''}`)
    lastSequence.set(source, BigInt(sequence))
    charged = fee
    const res = await confirm(tx, sent.hash)
    if (res.status === 'NOT_FOUND') {
      lastSequence.delete(source)
      throw new Error(`transaction ${sent.hash} was not confirmed in time; check it before sending again`)
    }
    charged = BigInt(res.resultXdr.feeCharged)
    if (res.status !== 'SUCCESS' && !allowFailure) throw new Error(`transaction ${sent.hash} ended ${res.status}`)
    return {
      hash: sent.hash, ledger: res.ledger, at: new Date(Number(res.createdAt) * 1000).toISOString(),
      value: res.status === 'SUCCESS' ? res.returnValue : undefined, fee: charged, ok: res.status === 'SUCCESS',
    }
  } finally {
    budget.reserved -= fee
    budget.charged += charged
  }
}

type SendOptions = {
  build?: (b: TransactionBuilder) => void
  /** Sends a transaction that is expected to fail on the ledger, and returns it instead of throwing. */
  allowFailure?: boolean
}

// Signs and sends one transaction, then waits for its result. Contract calls are simulated first.
export function send(signer: Keypair, ops: xdr.Operation | xdr.Operation[], options: SendOptions | ((b: TransactionBuilder) => void) = {}) {
  const { build, allowFailure } = typeof options === 'function' ? { build: options, allowFailure: false } : options
  const id = signer.publicKey()
  return inTurn(id, async () => {
    for (let attempt = 1; ; attempt++) {
      const b = new TransactionBuilder(await loadAccount(id), { fee: String(Number(BASE_FEE) * 100), networkPassphrase: PASSPHRASE }).setTimeout(90)
      for (const op of [ops].flat()) b.addOperation(op)
      build?.(b)
      let tx = b.build()
      if ((tx.operations as { type: string }[]).some((o) => o.type === 'invokeHostFunction')) {
        const sim = await server.simulateTransaction(tx)
        if (rpc.Api.isSimulationError(sim)) throw new ContractRefusal(sim.error)
        tx = rpc.assembleTransaction(tx, sim).build()
      }
      tx.sign(signer)
      try {
        return await submit(id, tx.sequence, tx, allowFailure)
      } catch (e) {
        // Another process used this account in between. Nothing was accepted, so it is safe to build again.
        if (attempt >= 4 || !String((e as Error).message).startsWith('transaction not accepted: ERROR') || !isBadSequence((e as Error).message)) throw e
        lastSequence.delete(id)
        await sleep(2000 * attempt)
      }
    }
  })
}

function isBadSequence(message: string) {
  const encoded = message.split(' ').at(-1)
  try {
    return JSON.stringify(xdr.TransactionResult.fromXDR(encoded!, 'base64').result).includes('txBadSeq')
  } catch {
    return false
  }
}

export const invoke = (signer: Keypair, contract: string, fn: string, ...args: xdr.ScVal[]) =>
  send(signer, new Contract(contract).call(fn, ...args) as xdr.Operation)

const plainTx = (source: string, op: xdr.Operation, data?: xdr.SorobanTransactionData, sequence = '0') => {
  const b = new TransactionBuilder(new Account(source, sequence), { fee: BASE_FEE, networkPassphrase: PASSPHRASE }).addOperation(op).setTimeout(120)
  return (data ? b.setSorobanData(data) : b).build()
}

// Runs a call without sending it. Needs no key; the source account decides whose signature is assumed present.
export async function simulate(source: string, contract: string, fn: string, args: xdr.ScVal[], enforceAuth = false) {
  const tx = plainTx(source, new Contract(contract).call(fn, ...args) as xdr.Operation)
  const sim = await server.simulateTransaction(tx, undefined, enforceAuth ? 'enforce' : undefined)
  if (rpc.Api.isSimulationError(sim)) throw new ContractRefusal(sim.error)
  return sim.result!.retval
}

// Network fee for a storage or upload operation, with a small margin for rent moving before it is applied.
async function quoteFor(source: string, op: xdr.Operation, data?: xdr.SorobanTransactionData) {
  const sim = await server.simulateTransaction(plainTx(source, op, data))
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error)
  return { sim, fee: (BigInt(sim.minResourceFee) * 105n) / 100n }
}

// Sends an operation whose fee may be above 429 XLM, the most a transaction's own fee field can hold.
// A fee-bump transaction pays it, because its fee field is larger.
function sendCostly(signer: Keypair, op: xdr.Operation, data?: xdr.SorobanTransactionData) {
  const id = signer.publicKey()
  return inTurn(id, async () => {
    const { sim, fee } = await quoteFor(id, op, data)
    const plain = plainTx(id, op, data, (await loadAccount(id)).sequenceNumber())
    const t = (plain.toEnvelope() as any).value.tx
    const inner = new Transaction(xdr.TransactionEnvelope.envelopeTypeTx(new xdr.TransactionV1Envelope({
      tx: new xdr.Transaction({
        sourceAccount: t.sourceAccount, fee: t.fee, seqNum: t.seqNum, cond: t.cond, memo: t.memo, operations: t.operations,
        ext: xdr.TransactionExt.sorobanData(sim.transactionData.setResourceFee(fee.toString()).build()),
      }),
      signatures: [],
    })), PASSPHRASE)
    inner.sign(signer)
    const bump = TransactionBuilder.buildFeeBumpTransaction(signer, BASE_FEE, inner, PASSPHRASE)
    bump.sign(signer)
    return submit(id, plain.sequence, bump)
  })
}

export const codeKey = (wasmHash: string) => xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: Buffer.from(wasmHash, 'hex') }))
export const instanceKey = (contract: string) => new Contract(contract).getFootprint()
export const dataKey = (contract: string, key: xdr.ScVal) => xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
  contract: new Address(contract).toScAddress(), key, durability: xdr.ContractDataDurability.persistent,
}))
// A key of a contract enum with one value, such as Receipt(id).
export const enumKey = (contract: string, name: string, value: xdr.ScVal) =>
  dataKey(contract, xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(name), value]))

const extension = (keys: xdr.LedgerKey[], extendTo: number) =>
  [Operation.extendFootprintTtl({ extendTo }), new SorobanDataBuilder().setReadOnly(keys).build()] as const
const restoration = (keys: xdr.LedgerKey[]) =>
  [Operation.restoreFootprint({}), new SorobanDataBuilder().setReadWrite(keys).build()] as const
export const quoteExtend = async (source: string, keys: xdr.LedgerKey[], extendTo: number) => (await quoteFor(source, ...extension(keys, extendTo))).fee
export const quoteRestore = async (source: string, keys: xdr.LedgerKey[]) => (await quoteFor(source, ...restoration(keys))).fee
export const extend = (signer: Keypair, keys: xdr.LedgerKey[], extendTo: number) => sendCostly(signer, ...extension(keys, extendTo))
export const restore = (signer: Keypair, keys: xdr.LedgerKey[]) => sendCostly(signer, ...restoration(keys))

// Ledger each entry lives until. Missing from the map means the network does not hold it in live storage.
export async function expiries(keys: xdr.LedgerKey[]) {
  const found = new Map<string, number>()
  let latest = 0
  for (let i = 0; i < keys.length || i === 0; i += 100) {
    const res = await server.getLedgerEntries(...keys.slice(i, i + 100))
    latest = res.latestLedger
    for (const e of res.entries) if (e.liveUntilLedgerSeq !== undefined) found.set(e.key.toXDR('base64'), e.liveUntilLedgerSeq)
  }
  return { latest, found }
}

export const deployedAlready = async (contract: string) => (await server.getLedgerEntries(instanceKey(contract))).entries.length > 0

// Uploads contract code unless the network already has it.
export async function uploadCode(signer: Keypair, wasm: Buffer) {
  if ((await server.getLedgerEntries(codeKey(Buffer.from(hash(wasm)).toString('hex')))).entries.length) return null
  const op = Operation.uploadContractWasm({ wasm })
  const { fee } = await quoteFor(signer.publicKey(), op)
  console.log(`uploading code, network fee up to ${xlm(fee)} XLM`)
  return sendCostly(signer, op)
}

// Creates accounts that do not exist yet, with free test XLM.
export async function fund(ids: string[]) {
  await Promise.all(ids.map(async (id) => {
    for (let attempt = 1; ; attempt++) {
      if (await server.getAccount(id).then(() => true, () => false)) return
      const res = await fetch(`https://friendbot.stellar.org/?addr=${id}`)
      await res.text()
      if (!res.ok && attempt >= 5) throw new Error(`the testnet faucet refused to fund ${id} (${res.status}); try again in a minute`)
      if (!res.ok) await sleep(2000 * attempt)
    }
  }))
}

export type Token = { code: string; contract: string; issuer: string | null; limit?: string }
export type Transaction_ = {
  label: string; hash: string; at?: string
  /** Contract function called, checked against the ledger by the verify script. */
  fn?: string
  deposit?: string
  /** True when the ledger must show this transaction as failed. */
  refused?: boolean
}
export type Deployment = {
  network: string; rpcUrl: string; horizonUrl?: string; collector: string; wasmHash?: string; startLedger: number
  admin: string; operator: string; intake: string; treasury: string; exchange: string; payer?: string; custodian?: string; voucher?: string
  window?: number; expiry?: number; tokens: Token[]; transactions: Transaction_[]
  deposits?: SavedDeposit[]
  invoices?: { id: string; label: string; token: string; amount: string; paid: string; excess: string }[]
  refusals?: SavedRefusal[]
}
export type SavedDeposit = {
  id: string; label: string; at: string; kind: 'receipt' | 'unclaimed'; token: string; amount: string; sender: string; payment: string
  /** Final state for unclaimed money: parked or refunded. For a receipt: swept or receipted. */
  state: string
  refund?: { hash: string; to: string; customerId: string | null }
}
export type SavedRefusal = {
  label: string; at: string; error: string; code: number | null
  /** Present when anyone can repeat the refused call later and get the same answer. */
  repeat?: { source: string; fn: string; deposit: string }
}

export function deploymentPath(name?: string) {
  if (name !== undefined) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) throw new Error('a deployment name uses small letters, digits and dashes')
    return join(ROOT, 'deployments', `${name}.json`)
  }
  return process.env.ROSSBY_DEPLOYMENT ?? join(ROOT, 'deployments', 'local.json')
}
export function readDeployment(name?: string): Deployment {
  const path = deploymentPath(name)
  if (!existsSync(path)) {
    const known = readdirSync(join(ROOT, 'deployments')).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5))
    throw new Error(`no deployment file at ${path}. Known names: ${known.join(', ') || 'none'}`)
  }
  return JSON.parse(readFileSync(path, 'utf8'))
}
export function writeDeployment(path: string, d: Deployment) {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(`${path}.next`, JSON.stringify(d, null, 2) + '\n')
  renameSync(`${path}.next`, path)
}

export type ChainEvent = Awaited<ReturnType<typeof server.getEvents>>['events'][number]
// Reads every matching event from a ledger to now, following pages. Starts later if the network no longer keeps that ledger.
export async function readEvents(from: number, filters: rpc.Api.EventFilter[]) {
  const { oldestLedger, latestLedger } = await server.getHealth()
  const start = Math.max(from, oldestLedger + 20)
  const events: ChainEvent[] = []
  let page = await server.getEvents({ startLedger: Math.min(start, latestLedger), filters, limit: 1000 })
  for (;;) {
    events.push(...page.events)
    // The first half of a cursor is a ledger position: the ledger number shifted left by 32 bits.
    const reached = Number(BigInt(page.cursor.split('-')[0]) >> 32n)
    if (page.events.length === 0 && reached >= latestLedger - 1) break
    page = await server.getEvents({ cursor: page.cursor, filters, limit: 1000 })
  }
  return { events, complete: from >= oldestLedger }
}

export const main = (run: () => Promise<unknown>) =>
  run().catch((e: Error) => {
    console.error(`\n${e.message}`)
    process.exitCode = 1
  })

export { Operation, XLM }
