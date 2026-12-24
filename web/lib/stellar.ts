import { readFileSync } from 'node:fs'
import { Account, Address, Asset, BASE_FEE, Contract, Keypair, Networks, Operation, StrKey, Transaction, TransactionBuilder, extractBaseAddress, nativeToScVal, rpc, scValToNative, xdr } from '@stellar/stellar-sdk'
import type { Chain, ChainEvent, ChainInvoice, DepositRecord, EventPage, Position, Read, Receipt, Role, Sent, Unclaimed } from './chain.ts'
import type { Db } from './db.ts'
import { inRoot, type Deployment, type DeploymentToken } from './env.ts'
import { ApiError, ChainError, ContractError, redact } from './errors.ts'
import { history } from './history.ts'
import { inTurn } from './queue.ts'

const PASSPHRASE = Networks.TESTNET
const FEE = String(Number(BASE_FEE) * 100)
const PAGE = 1000
const SPAN = 2000
const MIN_SPAN = 50
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

type Kind = 'bytes' | 'u64' | 'u64?' | 'u32' | 'i128' | 'bool' | 'address'
const DEPOSIT: Kind[] = ['address', 'i128', 'address', 'bytes']
export const SIGNATURES: Record<string, Kind[]> = {
  receipt: ['bytes', 'u64', ...DEPOSIT, 'bool'],
  collect: ['bytes', 'u64', ...DEPOSIT, 'bool'],
  park: ['bytes', ...DEPOSIT, 'u32', 'u64?', 'bool'],
  collect_unclaimed: ['bytes', ...DEPOSIT, 'u32', 'u64?', 'bool'],
  sweep: ['bytes'],
  claim: ['bytes'],
  request_credit: ['bytes', 'u64'],
  accept_credit: ['bytes', 'u64'],
  register_custodian: ['address', 'address'],
  vouch: ['bytes', 'address'],
  challenge: ['bytes'],
  approve: ['bytes'],
  settle: ['bytes'],
  expire: ['bytes'],
  create_invoice: ['u64', 'address', 'i128'],
  cancel_invoice: ['u64'],
}

function encode(kind: Kind, value: unknown): xdr.ScVal {
  switch (kind) {
    case 'bytes': return nativeToScVal(Buffer.from(value as string, 'hex'), { type: 'bytes' })
    case 'address': return new Address(value as string).toScVal()
    case 'bool': return nativeToScVal(value as boolean)
    case 'u64?': return value === null ? nativeToScVal(null) : nativeToScVal(value, { type: 'u64' })
    default: return nativeToScVal(value, { type: kind })
  }
}

export const operation = (collector: string, fn: string, args: unknown[]) =>
  new Contract(collector).call(fn, ...SIGNATURES[fn].map((k, i) => encode(k, args[i])))

// Byte values become hex text and missing values null, all the way down.
function tidy(v: unknown): any {
  if (v instanceof Uint8Array) return Buffer.from(v).toString('hex')
  if (Array.isArray(v)) return v.map(tidy)
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, tidy(x)]))
  return v ?? null
}
const native = (v: xdr.ScVal | undefined) => (v ? tidy(scValToNative(v)) : null)

// The first line names what stopped the call; later lines are the trace.
export function simulationError(error: string): Error {
  const code = /^HostError: Error\(Contract, #(\d+)\)/.exec(error)
  if (code) return new ContractError(Number(code[1]))
  if (/^HostError: Error\(Auth/.test(error)) return new ChainError('This step needs the signature of another account.')
  return new ChainError('The network would not run this step.', { cause: redact(error.slice(0, 500)) })
}

// Keeps server addresses and raw replies out of messages; the detail stays in `cause`.
async function rpcCall<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (e) {
    if (e instanceof ApiError || e instanceof ChainError || e instanceof ContractError) throw e
    const m = e as { code?: number; message?: string }
    throw new ChainError('The Stellar network did not answer. This will be tried again.', { cause: redact(`${m.code ?? ''} ${m.message ?? String(e)}`) })
  }
}

const cursorLedger = (cursor: string) => Number(BigInt(cursor.split('-')[0]) >> 32n)
const endsLedger = (cursor: string) => cursor.endsWith('-4294967295')

export class StellarChain implements Chain {
  readonly server: rpc.Server
  private readonly d: Deployment
  private readonly db: Db
  private keys: Record<string, Keypair> | undefined
  private span = SPAN

  constructor(d: Deployment, db: Db) {
    this.server = new rpc.Server(d.rpcUrl, { allowHttp: d.rpcUrl.startsWith('http://') })
    this.d = d
    this.db = db
  }

  // Secret keys are read from .rossby/ only when something has to be signed.
  key(role: Role): Keypair {
    if (!this.keys) {
      let saved: Record<string, string>
      try {
        saved = JSON.parse(readFileSync(/* turbopackIgnore: true */ inRoot('.rossby/keys.json'), 'utf8'))
      } catch {
        throw new ChainError('The signing keys are not set up on this server.')
      }
      this.keys = Object.fromEntries(Object.entries(saved).map(([r, s]) => [r, Keypair.fromSecret(s)]))
    }
    const key = this.keys[role]
    if (!key) throw new ChainError(`The ${role} key is not set up on this server.`)
    return key
  }

  async events(after: { cursor: string } | { start: number }, upTo: number): Promise<EventPage> {
    const { collector, intake, tokens } = this.d
    const transfer = nativeToScVal('transfer', { type: 'symbol' }).toXDR('base64')
    const filters = [
      ...[collector, intake].map((to) => ({
        type: 'contract' as const, contractIds: tokens.map((t) => t.contract),
        topics: [[transfer, '*', new Address(to).toScVal().toXDR('base64'), '*']],
      })),
      { type: 'contract' as const, contractIds: [collector] },
    ]
    let missed: EventPage['missed'] = null
    let older: ChainEvent[] = []
    // Mid-ledger positions continue by cursor. Whole ledgers are read by range, which keeps each request small.
    let start = 'start' in after ? after.start : cursorLedger(after.cursor) + 1
    let cursor = 'cursor' in after && !endsLedger(after.cursor) ? after.cursor : null
    for (let wait = 1; ; wait++) {
      const end = Math.min(start + this.span, upTo + 1)
      try {
        const r = await this.server.getEvents(cursor ? { cursor, filters, limit: PAGE } : { startLedger: start, endLedger: end, filters, limit: PAGE })
        const events = r.events.filter((e) => e.ledger <= upTo)
        const full = r.events.length >= PAGE
        const last = cursorLedger(r.cursor)
        // Events past `upTo` stay unread until the next call.
        const reached = last > upTo || (cursor !== null && !full && last >= upTo)
        const next = reached ? endOf(upTo) : r.cursor
        return { events: [...older, ...events.flatMap((e) => this.event(e) ?? [])], cursor: next, through: endsLedger(next) ? cursorLedger(next) : cursorLedger(next) - 1, missed }
      } catch (e) {
        const { code, message = '' } = e as { code?: number; message?: string }
        const range = /within the ledger range: (\d+) - (\d+)/.exec(message)
        const oldest = Number(range?.[1])
        if (range && start < oldest) {
          // A little headroom, because the oldest ledger keeps moving.
          missed = { from: cursor ? cursorLedger(cursor) : start, to: oldest + 9 }
          start = oldest + 10
          cursor = null
          const { from, to } = missed
          older = await rpcCall(() => history({
            horizonUrl: this.d.horizonUrl, collector, accounts: [this.d.operator, intake, this.d.admin, this.d.custodian].filter(Boolean), from, to, deposit: (id) => this.deposit(id),
          }))
          // The balance check still catches a payment that was never recorded.
          missed = null
        } else if (code === -32001 && (cursor || this.span > MIN_SPAN)) {
          if (cursor) {
            // Reading the rest of that ledger again is harmless: known events are ignored.
            start = cursorLedger(cursor)
            cursor = null
          }
          this.span = Math.max(MIN_SPAN, Math.floor(this.span / 2))
        } else if (range && wait <= 5) {
          // This node has not reached the ledger yet.
          await sleep(1000)
        } else {
          return rpcCall(() => Promise.reject(e))
        }
      }
    }
  }

  private event(e: rpc.Api.EventResponse): ChainEvent | null {
    const base = { id: e.id, ledger: e.ledger, at: new Date(e.ledgerClosedAt).toISOString(), tx: e.txHash }
    const token = e.contractId?.toString() ?? ''
    if (token === this.d.collector) {
      const [name, ...topics] = e.topic.map(native)
      return { ...base, kind: 'collector', name: String(name), topics, data: native(e.value) ?? {} }
    }
    const [, from, to] = e.topic.map((t) => {
      try {
        return String(scValToNative(t))
      } catch {
        return 'unknown'
      }
    })
    // The value is the amount alone, or a map that also carries the number the payment named.
    const value = scValToNative(e.value) as bigint | { amount: bigint; to_muxed_id?: unknown }
    const [amount, muxedId] = typeof value === 'bigint' ? [value, null] : [value.amount, value.to_muxed_id ?? null]
    return { ...base, kind: 'transfer', token, from, to, amount, muxedId }
  }

  // Runs a view without sending anything.
  private async view<T>(fn: string, ...args: xdr.ScVal[]): Promise<Read<T>> {
    return rpcCall(async () => {
      const source = new Account(this.d.operator, '0')
      const tx = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: PASSPHRASE })
        .addOperation(new Contract(this.d.collector).call(fn, ...args)).setTimeout(60).build()
      const sim = await this.server.simulateTransaction(tx)
      if (rpc.Api.isSimulationError(sim)) throw simulationError(sim.error)
      return { value: native(sim.result?.retval) as T, ledger: sim.latestLedger }
    })
  }

  position = (token: string) => this.view<Position>('position', encode('address', token))
  invoice = (id: string) => this.view<ChainInvoice | null>('get_invoice', encode('u64', BigInt(id)))
  paused = async () => (await this.view<boolean>('paused')).value
  custodian = async (account: string) => (await this.view<string | null>('get_custodian', encode('address', account))).value

  async deposit(id: string): Promise<Read<DepositRecord>> {
    const [r, u] = await Promise.all([
      this.view<Receipt | null>('get_receipt', encode('bytes', id)),
      this.view<Unclaimed | null>('get_unclaimed', encode('bytes', id)),
    ])
    return { value: { receipt: r.value, unclaimed: u.value }, ledger: Math.min(r.ledger, u.ledger) }
  }

  call(role: Role, fn: string, args: unknown[]): Promise<Sent> {
    return this.sign(role, operation(this.d.collector, fn, args))
  }

  private sign(role: Role, op: xdr.Operation): Promise<Sent> {
    const key = this.key(role)
    return inTurn(this.db, key.publicKey(), () => rpcCall(async () => {
      for (let attempt = 1; ; attempt++) {
        const tx = await this.prepare(key.publicKey(), op, 60)
        tx.sign(key)
        const sent = await this.server.sendTransaction(tx)
        // Not accepted, so sending again cannot run it twice.
        if (sent.status === 'TRY_AGAIN_LATER' || sent.status === 'ERROR') {
          if (attempt < 4) {
            await sleep(2000)
            continue
          }
          throw new ChainError('The network did not accept the transaction. This will be tried again.')
        }
        return this.result(sent.hash, tx)
      }
    }))
  }

  // Simulated and ready to sign. Throws when the call would fail or needs any other signature.
  async prepare(account: string, op: xdr.Operation, seconds: number): Promise<Transaction> {
    const source = await this.server.getAccount(account)
    const raw = new TransactionBuilder(source, { fee: FEE, networkPassphrase: PASSPHRASE }).addOperation(op).setTimeout(seconds).build()
    const sim = await this.server.simulateTransaction(raw)
    if (rpc.Api.isSimulationError(sim)) throw simulationError(sim.error)
    if (sim.result?.auth.some((a) => a.credentials.type !== 'sorobanCredentialsSourceAccount')) {
      throw new ChainError('This step needs the signature of another account.')
    }
    return rpc.assembleTransaction(raw, sim).build()
  }

  build = (account: string, fn: string, args: unknown[]) =>
    rpcCall(async () => (await this.prepare(account, operation(this.d.collector, fn, args), 300)).toXDR())

  // An ordinary Stellar payment, ready to sign.
  buildPayment = (account: string, to: string, token: DeploymentToken, amount: string) =>
    rpcCall(async () => {
      const source = await this.server.getAccount(account).catch((e: Error) => {
        if (/not found/i.test(e.message)) throw new ApiError(409, 'This account is empty. Get free test XLM first.')
        throw e
      })
      return new TransactionBuilder(source, { fee: FEE, networkPassphrase: PASSPHRASE })
        .addOperation(Operation.payment({ destination: to, asset: assetOf(token), amount })).setTimeout(300).build().toXDR()
    })

  async submit(tx: Transaction): Promise<Sent> {
    return rpcCall(async () => {
      const sent = await this.server.sendTransaction(tx)
      if (sent.status === 'TRY_AGAIN_LATER') throw new ChainError('The network is busy. Please send this again.')
      if (sent.status === 'ERROR') throw new ChainError('The network did not accept this transaction. Build it again and sign it once more.')
      return this.result(sent.hash, tx)
    })
  }

  // The network can drop a transaction it has accepted. The same signed transaction can only run once, so it is sent again while waiting.
  private async result(hash: string, tx: Transaction): Promise<Sent> {
    let r = await this.server.getTransaction(hash)
    for (let i = 1; r.status === 'NOT_FOUND' && i <= 60; i++) {
      await sleep(1000)
      if (i % 8 === 0) await this.server.sendTransaction(tx).catch(() => {})
      r = await this.server.getTransaction(hash)
    }
    if (r.status === 'NOT_FOUND') throw new ChainError('The network has not confirmed this transaction yet.')
    if (r.status === 'FAILED') throw new ChainError('The network ran this step, but it did not go through.')
    return { hash, at: new Date(r.createdAt * 1000).toISOString(), ledger: r.ledger, value: native(r.returnValue) }
  }
}

const endOf = (ledger: number) => `${((BigInt(ledger) << 32n) + 0xffffffffn).toString().padStart(19, '0')}-4294967295`

const assetOf = (t: DeploymentToken) => (t.issuer ? new Asset(t.code, t.issuer) : Asset.native())

// Accepts a signed transaction only when it is exactly one payment to `to`, in a token we take.
export function readPayment(text: string, to: string, tokens: DeploymentToken[]): Transaction | null {
  try {
    const tx = TransactionBuilder.fromXDR(text, PASSPHRASE)
    if (!(tx instanceof Transaction) || tx.operations.length !== 1 || tx.signatures.length === 0) return null
    const [op] = tx.operations
    if (op.type !== 'payment' || !tokens.some((t) => assetOf(t).equals(op.asset))) return null
    return (op.destination.startsWith('M') ? extractBaseAddress(op.destination) : op.destination) === to ? tx : null
  } catch {
    return null
  }
}

// Accepts a signed transaction only when it is exactly one allowed call to the collector.
export function readSubmission(text: string, collector: string, allowed: Set<string>): { tx: Transaction; fn: string; args: unknown[] } | null {
  try {
    const tx = TransactionBuilder.fromXDR(text, PASSPHRASE)
    if (!(tx instanceof Transaction) || tx.operations.length !== 1 || tx.signatures.length === 0) return null
    const op = tx.operations[0]
    if (op.type !== 'invokeHostFunction' || op.func.type !== 'hostFunctionTypeInvokeContract') return null
    const { contractAddress, functionName, args } = op.func.invokeContract
    const fn = Buffer.from(functionName.bytes).toString()
    if (Address.fromScAddress(contractAddress).toString() !== collector || !allowed.has(fn)) return null
    return { tx, fn, args: args.map(native) }
  } catch {
    return null
  }
}

export const isAccount = (a: string) => StrKey.isValidEd25519PublicKey(a)
export const isContract = (a: string) => StrKey.isValidContract(a)
