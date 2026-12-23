// Extends the life of everything the collector keeps on the ledger, and restores what has already lapsed.
import { parseArgs } from 'node:util'
import { scValToNative, xdr } from '@stellar/stellar-sdk'
import {
  addr, budget, bytes, codeKey, deploymentPath, enumKey, expiries, extend, fund, instanceKey, loadKeys, main, quoteExtend, quoteRestore,
  readDeployment, readEvents, restore, server, u64, writeDeployment, xlm, type Deployment,
} from './stellar.ts'

const LEDGERS_PER_DAY = 17_280
const BATCH = 40

export type Known = { through: number; receipts: string[]; unclaimed: string[]; invoices: string[]; custodians: string[] }
type Entry = { label: string; key: xdr.LedgerKey; required: boolean }

// Record ids seen in the contract's events, joined with the ones saved in the deployment file.
export async function findIds(d: Deployment & { known?: Known }) {
  const ids = {
    receipts: new Set(d.known?.receipts), unclaimed: new Set(d.known?.unclaimed),
    invoices: new Set([...(d.known?.invoices ?? []), ...(d.invoices ?? []).map((i) => i.id)]),
    custodians: new Set(d.known?.custodians),
  }
  for (const s of d.deposits ?? []) {
    if (s.kind === 'receipt' || s.state === 'credited') ids.receipts.add(s.id)
    if (s.kind === 'unclaimed') ids.unclaimed.add(s.id)
  }
  const from = Math.max(d.startLedger, d.known?.through ?? 0)
  const latest = (await server.getLatestLedger()).sequence
  const { events, complete } = await readEvents(from, [{ type: 'contract', contractIds: [d.collector] }])
  for (const e of events) {
    const [name, ...topics] = e.topic.map((t) => scValToNative(t))
    const deposit = topics.find((t) => t instanceof Uint8Array)
    const id = deposit && Buffer.from(deposit).toString('hex')
    // A credited deposit has both records under one id.
    if (id && ['receipted', 'swept', 'credited'].includes(name)) ids.receipts.add(id)
    if (id && ['parked', 'claimed', 'challenged', 'approved', 'refunded', 'credit_requested', 'credited'].includes(name)) ids.unclaimed.add(id)
    if (name.startsWith('invoice_')) ids.invoices.add(String(topics.find((t) => typeof t === 'bigint')))
    if (name === 'custodian_registered') ids.custodians.add(String(topics.find((t) => typeof t === 'string')))
  }
  const known: Known = {
    through: latest, receipts: [...ids.receipts], unclaimed: [...ids.unclaimed], invoices: [...ids.invoices], custodians: [...ids.custodians],
  }
  return { known, complete }
}

async function entriesOf(d: Deployment, known: Known): Promise<Entry[]> {
  const wasmHash = d.wasmHash ?? await codeHashOf(d.collector)
  const short = (id: string) => id.slice(0, 12)
  return [
    { label: 'contract code', key: codeKey(wasmHash), required: true },
    { label: 'contract instance', key: instanceKey(d.collector), required: true },
    ...d.tokens.flatMap((t) => [
      { label: `${t.code} token contract`, key: instanceKey(t.contract), required: true },
      // These two appear with the first deposit in the token.
      { label: `${t.code} totals`, key: enumKey(d.collector, 'Totals', addr(t.contract)), required: false },
      { label: `${t.code} balance`, key: enumKey(t.contract, 'Balance', addr(d.collector)), required: false },
    ]),
    ...known.receipts.map((id) => ({ label: `receipt ${short(id)}`, key: enumKey(d.collector, 'Receipt', bytes(id)), required: true })),
    ...known.unclaimed.map((id) => ({ label: `unclaimed ${short(id)}`, key: enumKey(d.collector, 'Unclaimed', bytes(id)), required: true })),
    ...known.invoices.map((id) => ({ label: `invoice ${id}`, key: enumKey(d.collector, 'Invoice', u64(BigInt(id))), required: true })),
    ...known.custodians.map((a) => ({ label: `custodian ${a.slice(0, 8)}`, key: enumKey(d.collector, 'Custodian', addr(a)), required: true })),
  ]
}

export async function codeHashOf(collector: string) {
  const { entries } = await server.getLedgerEntries(instanceKey(collector))
  if (!entries.length) throw new Error('the contract instance is not in live storage, and the deployment file has no wasmHash to work from')
  const executable = (entries[0].val as any).contractData.val.instance.executable
  return Buffer.from(executable.wasmHash.value).toString('hex')
}

const batches = <T>(list: T[]) => Array.from({ length: Math.ceil(list.length / BATCH) }, (_, i) => list.slice(i * BATCH, (i + 1) * BATCH))
const keysOf = (list: Entry[]) => list.map((e) => e.key)
const id = (e: Entry) => e.key.toXDR('base64')

if (import.meta.main) await main(async () => {
  const { values: args } = parseArgs({
    options: {
      name: { type: 'string' }, days: { type: 'string', default: '40' }, 'max-xlm': { type: 'string', default: '100' },
      'dry-run': { type: 'boolean', default: false },
    },
  })
  const days = Number(args.days)
  if (!Number.isInteger(days) || days < 1 || days > 180) throw new Error('--days must be a whole number from 1 to 180')
  budget.allow(Number(args['max-xlm']))
  const path = deploymentPath(args.name)
  const d = readDeployment(args.name) as Deployment & { known?: Known }
  const { known, complete } = await findIds(d)
  const all = await entriesOf(d, known)
  const before = await expiries(keysOf(all))
  // Optional entries that do not exist yet are left out. Required ones that are missing have been archived.
  const entries = all.filter((e) => e.required || before.found.has(id(e)))
  const lapsed = (e: Entry) => (before.found.get(id(e)) ?? 0) < before.latest
  const describe = (ledger: number | undefined, now: number) => {
    if (ledger === undefined || ledger < now) return 'ARCHIVED'
    const left = (ledger - now) / LEDGERS_PER_DAY
    return `${left.toFixed(1).padStart(6)} days  ${new Date(Date.now() + left * 86_400_000).toISOString().slice(0, 16)}Z`
  }
  console.log(`${path}\ncollector ${d.collector}, ledger ${before.latest}\n`)
  for (const e of entries) console.log(e.label.padEnd(26), describe(before.found.get(id(e)), before.latest))
  if (!complete) console.log('\nWARNING: the network no longer keeps every event since the last run. Records made in that gap and not saved in the file are not listed.')

  const extendTo = days * LEDGERS_PER_DAY
  const target = before.latest + extendTo
  const archived = entries.filter(lapsed)
  // Entries within an hour of the target are left alone, so a second run costs nothing.
  const due = entries.filter((e) => !lapsed(e) && before.found.get(id(e))! < target - 720)
  let cost = 0n
  for (const group of batches(archived)) cost += await quoteRestore(d.admin, keysOf(group))
  for (const group of batches(due)) cost += await quoteExtend(d.admin, keysOf(group), extendTo)
  console.log(`\n${archived.length} to restore, ${due.length} to extend to ${days} days, ${entries.length - archived.length - due.length} already there`)
  console.log(`quote: up to ${xlm(cost)} XLM${archived.length ? ', plus extending the restored entries' : ''} (limit ${args['max-xlm']})`)
  if (cost > budget.limit) throw new Error('stopped: the quote is above the limit. Raise --max-xlm or lower --days.')
  if (args['dry-run']) return console.log('dry run, nothing sent')

  if (archived.length || due.length) {
    const { admin } = loadKeys()
    await fund([admin.publicKey()])
    for (const group of batches(archived)) console.log('restored', group.length, (await restore(admin, keysOf(group))).hash)
    for (const group of batches([...archived, ...due])) console.log('extended', group.length, (await extend(admin, keysOf(group), extendTo)).hash)
  }

  const after = await expiries(keysOf(entries))
  const short = entries.filter((e) => (after.found.get(id(e)) ?? 0) < target - 720)
  for (const e of entries) console.log(e.label.padEnd(26), describe(after.found.get(id(e)), after.latest), short.includes(e) ? ' SHORT' : '')
  // Saved so records stay known after the network drops their events. The file is read again in case it changed meanwhile.
  writeDeployment(path, { ...readDeployment(args.name), known } as Deployment)
  console.log(`\nfees ${xlm(budget.charged)} XLM`)
  if (short.length) throw new Error(`${short.length} of ${entries.length} entries fall short of ${days} days`)
  console.log(`all ${entries.length} entries last at least ${days} days`)
})
