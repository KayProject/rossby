// Checks a deployment file against the public ledger. Needs no keys and sends nothing.
import { parseArgs } from 'node:util'
import { scValToNative, xdr } from '@stellar/stellar-sdk'
import { STATES, errorName, fromUnits, toUnits, views } from './collector.ts'
import { codeHashOf } from './renew.ts'
import { ContractRefusal, HORIZON_URL, bytes, deploymentPath, main, readDeployment, server, simulate, type Deployment } from './stellar.ts'

type Movement = { from: string; to: string; amount: string; asset_code?: string; destination_muxed_id?: string }
export type Operation = {
  transaction_successful: boolean; source_account: string; created_at: string; type: string
  parameters?: { value: string }[]; asset_balance_changes?: Movement[]
  from?: string; to?: string; to_muxed_id?: string; amount?: string; asset_code?: string
}
export type Sources = {
  /** Operations of a transaction, or null when the network does not know the hash. */
  operations: (hash: string) => Promise<Operation[] | null>
  codeHash: (collector: string) => Promise<string>
  read: ReturnType<typeof views>
  /** Repeats a refused call without sending it. Returns the contract's error number, or null when it is allowed. */
  refusal: (source: string, fn: string, deposit: string) => Promise<number | null>
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export function liveSources(d: Deployment): Sources {
  const cache = new Map<string, Promise<Operation[] | null>>()
  const fetchOperations = async (hash: string) => {
    for (let attempt = 1; ; attempt++) {
      const horizon = d.horizonUrl ?? HORIZON_URL
      const res = await fetch(`${horizon}/transactions/${hash}/operations?limit=200`).catch(() => {
        throw new Error(`Could not reach Horizon at ${horizon}. Check your connection.`)
      })
      if (res.ok) return ((await res.json()) as { _embedded: { records: Operation[] } })._embedded.records
      await res.text()
      if (res.status === 404 || res.status === 400) return null
      if (attempt === 5) throw new Error(`the public history server answered ${res.status}`)
      await sleep(1000 * attempt)
    }
  }
  return {
    operations: (hash) => {
      if (!cache.has(hash)) cache.set(hash, fetchOperations(hash))
      return cache.get(hash)!
    },
    codeHash: codeHashOf,
    read: views(d.collector, d.admin),
    refusal: (source, fn, deposit) => simulate(source, d.collector, fn, [bytes(deposit)]).then(() => null, (e) => {
      if (e instanceof ContractRefusal && e.code !== null) return e.code
      throw e
    }),
  }
}

// Every token movement in an operation, whether a classic payment or a contract call.
const movements = (ops: Operation[]): Movement[] => ops.flatMap((o) => o.type === 'payment'
  ? [{ from: o.from!, to: o.to!, amount: o.amount!, asset_code: o.asset_code, destination_muxed_id: o.to_muxed_id }]
  : o.asset_balance_changes ?? [])

const nativeOf = (value: string) => {
  const v = scValToNative(xdr.ScVal.fromXDR(value, 'base64'))
  return v instanceof Uint8Array ? Buffer.from(v).toString('hex') : String(v)
}

export type Check = { name: string; problem: string | null }

// Runs every check and returns the results. Nothing stops at the first problem.
export async function verify(d: Deployment, from: Sources = liveSources(d)): Promise<Check[]> {
  const jobs: (() => Promise<Check>)[] = []
  const check = (name: string, run: () => Promise<void>) =>
    jobs.push(() => run().then(() => ({ name, problem: null }), (e: Error) => ({ name, problem: e.message.slice(0, 300) })))
  const need = (ok: unknown, problem: string) => {
    if (!ok) throw new Error(problem)
  }
  const same = (what: string, found: unknown, expected: unknown) => need(String(found) === String(expected), `${what} is ${found}, the file says ${expected}`)
  const code = (contract: string) => {
    const t = d.tokens.find((x) => x.contract === contract)
    need(t, 'the token is not one of this deployment')
    return t!.issuer ? t!.code : undefined
  }
  const history = async (hash: string) => {
    const ops = await from.operations(hash)
    need(ops?.length, `the network has no transaction ${hash}`)
    return ops!
  }
  const accounts = new Set([
    d.admin, d.operator, d.intake, d.treasury, d.exchange, d.payer, d.custodian, d.voucher, ...d.tokens.map((t) => t.issuer),
  ].filter(Boolean))

  if (d.wasmHash) check('contract code', async () => same('code hash', await from.codeHash(d.collector), d.wasmHash))
  check('contract settings', async () => {
    const c = await from.read.config()
    for (const role of ['admin', 'operator', 'intake', 'treasury'] as const) same(role, c[role], d[role])
    same('token list', c.tokens, d.tokens.map((t) => t.contract))
    if (d.window === undefined) return
    need(c.limits, 'this contract is an older version than the file describes')
    same('limits', c.limits.map(toUnits), d.tokens.map((t) => t.limit))
    same('window', c.window, d.window)
    same('expiry', c.expiry, d.expiry)
  })
  if (d.custodian) check('exchange key', async () => same('registered key', await from.read.custodian(d.custodian!), d.voucher))
  for (const t of d.tokens) check(`${t.code} books`, async () => {
    const p = await from.read.position(t.contract)
    const held = p.receipted - p.swept + (p.parked ?? 0n) - (p.refunded ?? 0n) - (p.credited ?? 0n)
    need(p.held === held && p.unmatched === p.balance - held, 'the totals do not add up')
    need(p.unmatched >= 0n, `the contract holds ${toUnits(-p.unmatched)} less than it recorded`)
  })

  for (const t of d.transactions) check(`${t.label} ${t.hash.slice(0, 8)}`, async () => {
    const ops = await history(t.hash)
    need(ops.every((o) => o.transaction_successful !== !!t.refused), t.refused ? 'expected the ledger to refuse this, but it succeeded' : 'the transaction failed on the ledger')
    need(ops.every((o) => accounts.has(o.source_account)), 'the transaction was not sent by an account of this deployment')
    if (t.at) same('time', Date.parse(ops[0].created_at), Date.parse(t.at))
    if (t.fn) {
      const [contract, fn, first] = (ops[0].parameters ?? []).map((p) => nativeOf(p.value))
      same('contract called', contract, d.collector)
      same('function called', fn, t.fn)
      if (t.deposit) same('deposit', first, t.deposit)
    } else if (t.deposit) {
      need(movements(ops).some((m) => m.to === d.collector || m.to === d.intake), 'the payment did not go to the collector or the intake account')
    }
  })

  // One payment can become two records, when an invoice takes part of it. Together they must equal the payment.
  const byPayment = Map.groupBy(d.deposits ?? [], (s) => s.payment)
  for (const [payment, list] of byPayment) check(`payment behind ${list[0].label}`, async () => {
    const total = list.reduce((sum, s) => sum + fromUnits(s.amount), 0n)
    const paid = movements(await history(payment)).find((m) => m.to === d.collector || m.to === d.intake)
    need(paid, 'the payment did not go to the collector or the intake account')
    same('sender', paid!.from, list[0].sender)
    same('token', paid!.asset_code, code(list[0].token))
    need(fromUnits(paid!.amount) === total, `the payment was ${paid!.amount}, the records add up to ${toUnits(total)}`)
  })

  for (const s of d.deposits ?? []) check(`record of ${s.label}`, async () => {
    const [receipt, unclaimed] = await Promise.all([
      s.kind === 'receipt' || s.state === 'credited' ? from.read.receipt(s.id) : null, s.kind === 'unclaimed' ? from.read.unclaimed(s.id) : null,
    ])
    for (const [kind, record] of [['receipt', receipt], ['unclaimed', unclaimed]] as const) {
      if (kind !== s.kind && !(kind === 'receipt' && s.state === 'credited')) continue
      need(record, `the contract has no ${kind} record ${s.id}`)
      same('token', record!.token, s.token)
      same('sender', record!.sender, s.sender)
      same('original payment', Buffer.from(record!.tx).toString('hex'), s.payment)
      // A credit to an invoice may take less than the deposit; any other receipt matches it exactly.
      if (kind === s.kind) same('amount', toUnits(record!.amount), s.amount)
      else need(record!.amount > 0n && record!.amount <= fromUnits(s.amount), 'the credited receipt is larger than the deposit')
    }
    if (s.state === 'credited') same('credited to', receipt!.customer, unclaimed!.credit_to)
    if (s.state === 'swept') need(receipt!.swept_at, 'the file says swept, the contract does not')
    // Parked money can move on after the file was written; finished states cannot change.
    if (['refunded', 'credited'].includes(s.state)) same('state', STATES[unclaimed!.state], s.state)
  })

  for (const s of d.deposits ?? []) if (s.state === 'refunded') check(`refund of ${s.label}`, async () => {
    need(s.refund, 'the file has no refund transaction')
    const ops = await history(s.refund!.hash)
    need(ops.every((o) => o.transaction_successful), 'the refund failed on the ledger')
    const back = movements(ops).find((m) => m.from === d.collector)
    need(back, 'no money left the collector in this transaction')
    same('receiver', back!.to, s.sender)
    same('token', back!.asset_code, code(s.token))
    need(fromUnits(back!.amount) === fromUnits(s.amount), `${back!.amount} was refunded, not ${s.amount}`)
    same('customer number on the refund', back!.destination_muxed_id ?? null, s.refund!.customerId)
  })

  for (const i of d.invoices ?? []) check(`invoice ${i.id}`, async () => {
    const now = await from.read.invoice(i.id)
    need(now, 'the contract has no such invoice')
    same('token', now!.token, i.token)
    same('amount', toUnits(now!.amount), i.amount)
    need(now!.paid >= fromUnits(i.paid) && now!.excess >= fromUnits(i.excess), 'the contract shows less paid than the file')
  })

  for (const r of d.refusals ?? []) if (r.repeat) check(`still refused: ${r.label}`, async () => {
    const answer = await from.refusal(r.repeat!.source, r.repeat!.fn, r.repeat!.deposit)
    need(answer !== null, 'the contract would now allow this')
    need(answer === r.code, `refused with ${errorName(answer!)}, the file says ${r.error}`)
  })

  const results: Check[] = Array(jobs.length)
  let next = 0
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let i = next++; i < jobs.length; i = next++) results[i] = await jobs[i]()
  }))
  return results
}

if (import.meta.main) await main(async () => {
  const { values: args } = parseArgs({ options: { name: { type: 'string' } } })
  const d = readDeployment(args.name)
  await server.getHealth()
  console.log(`${deploymentPath(args.name)}\ncollector ${d.collector}\n`)
  const results = await verify(d)
  for (const r of results) console.log(r.problem ? 'FAIL' : 'ok  ', r.name, r.problem ? `\n       ${r.problem}` : '')
  const failed = results.filter((r) => r.problem).length
  console.log(`\n${results.length - failed} of ${results.length} checks passed`)
  if (!(d.deposits ?? []).length) console.log('This file has no recorded deposits yet; npm run proof adds them.')
  if (failed) throw new Error(`${failed} check${failed > 1 ? 's' : ''} failed`)
})
