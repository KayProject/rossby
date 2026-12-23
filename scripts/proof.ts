// Runs every deposit flow on testnet with real payments, checks each result, and saves the evidence to the deployment file.
// Stop the watcher for this deployment first: it would record the same payments.
import { parseArgs } from 'node:util'
import { Account, Asset, Contract, MuxedAccount, encodeMuxedContractAddress, nativeToScVal, scValToNative, xdr } from '@stellar/stellar-sdk'
import { REASON, STATES, errorName, invoiceStatus, toUnits, views } from './collector.ts'
import {
  ContractRefusal, Operation, addr, bool, budget, bytes, depositId, deploymentPath, i128, invoke, loadKeys, main, readDeployment, readEvents, send,
  simulate, u32, u64, writeDeployment, xlm, type Role, type SavedDeposit, type Sent,
} from './stellar.ts'

const UNIT = 10_000_000n
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const muxed = (account: string, id: string) => new MuxedAccount(new Account(account, '0'), id).accountId()
const need = (ok: boolean, what: string) => {
  if (!ok) throw new Error(`check failed: ${what}`)
}

await main(async () => {
  const { values: args } = parseArgs({ options: { name: { type: 'string', default: 'local' }, 'max-xlm': { type: 'string', default: '50' } } })
  budget.allow(Number(args['max-xlm']))
  const path = deploymentPath(args.name)
  const d = readDeployment(args.name)
  if (!d.window || !d.expiry || !d.payer || !d.custodian) throw new Error('this deployment uses the older contract; run setup for a new one')
  const keys = loadKeys()
  for (const role of ['admin', 'operator', 'intake', 'payer', 'custodian', 'voucher', 'exchange'] as const)
    if (keys[role].publicKey() !== d[role]) throw new Error(`the saved ${role} key does not belong to this deployment`)

  const [xlmToken, usdc] = d.tokens
  const usdcAsset = new Asset('USDC', usdc.issuer!)
  const read = views(d.collector, d.admin)
  const started = Date.now()
  d.deposits ??= []
  d.invoices ??= []
  d.refusals ??= []
  const save = () => writeDeployment(path, d)

  const record = (label: string, r: Sent, extra: { fn?: string; deposit?: string; refused?: boolean } = {}) => {
    d.transactions.push({ label, hash: r.hash, at: r.at, ...extra })
    save()
    console.log(`${String(Math.round((Date.now() - started) / 1000)).padStart(4)}s  ${label.padEnd(58)} ${r.hash}`)
    return r
  }
  const call = async (label: string, role: Role, fn: string, deposit: string, ...rest: xdr.ScVal[]) =>
    record(label, await invoke(keys[role], d.collector, fn, bytes(deposit), ...rest), { fn, deposit })

  // Confirms that the contract refuses a call, and with which answer.
  async function refuse(label: string, code: number, role: Role, fn: string, deposit: string, rest: xdr.ScVal[] = [], repeat = false) {
    const refusal = await simulate(d[role as 'admin'] ?? keys[role].publicKey(), d.collector, fn, [bytes(deposit), ...rest]).then(() => null, (e) => e)
    if (!(refusal instanceof ContractRefusal)) throw refusal ?? new Error(`check failed: ${label} was allowed`)
    need(refusal.code === code, `${label}: expected ${errorName(code)}, got ${refusal.code ? errorName(refusal.code) : refusal.message.slice(0, 200)}`)
    d.refusals!.push({
      label, at: new Date().toISOString(), error: errorName(code), code,
      ...(repeat ? { repeat: { source: keys[role].publicKey(), fn, deposit } } : {}),
    })
    save()
    console.log(`       ${label.padEnd(58)} refused: ${errorName(code)}`)
  }
  // Sends a call signed by the wrong account, so the refusal itself is on the ledger.
  async function refuseSigner(label: string, role: Role, fn: string, deposit: string, ...rest: xdr.ScVal[]) {
    const params = [bytes(deposit), ...rest]
    const refusal = await simulate(keys[role].publicKey(), d.collector, fn, params, true).then(() => null, (e: Error) => e)
    need(!!refusal && /Error\(Auth,/.test(refusal.message), `${label}: expected a missing signature`)
    const r = await send(keys[role], new Contract(d.collector).call(fn, ...params) as xdr.Operation, { allowFailure: true })
    need(!r.ok, `${label} was allowed`)
    record(label, r, { fn, deposit, refused: true })
    d.refusals!.push({ label, at: r.at, error: 'missing signature of the recorded sender', code: null })
    save()
  }

  type Paid = { id: string; hash: string; amount: bigint; sender: string; token: string; label: string; named: bigint | null; at: string }
  const outcomes: { paid: Paid; kind: SavedDeposit['kind']; refund?: SavedDeposit['refund']; part?: bigint }[] = []

  const transfers = async (r: Sent) => {
    const topic = nativeToScVal('transfer', { type: 'symbol' }).toXDR('base64')
    for (let i = 0; i < 10; i++) {
      const { events } = await readEvents(r.ledger, [{
        type: 'contract', contractIds: d.tokens.map((t) => t.contract), topics: [[topic, '**']],
      }])
      const mine = events.filter((e) => e.txHash === r.hash)
      if (mine.length) return mine.map((e) => {
        const value = scValToNative(e.value)
        const [, from, to] = e.topic.map((t) => scValToNative(t))
        return { id: e.id, from: from as string, to: to as string, amount: (value.amount ?? value) as bigint, named: (value.to_muxed_id ?? null) as bigint | null }
      })
      await sleep(2000)
    }
    throw new Error(`no transfer event found for ${r.hash}`)
  }

  // Pays the collector, or the intake account when `intake` is set, optionally carrying a number.
  async function pay(label: string, from: 'payer' | 'exchange' | 'custodian', units: string, number: string | null, intake = false, token = usdc): Promise<Paid> {
    const amount = BigInt(Math.round(Number(units) * 1e7))
    const base = intake ? d.intake : d.collector
    const to = number === null ? base : intake ? muxed(base, number) : encodeMuxedContractAddress(base, number)
    const r = intake
      ? await send(keys[from], Operation.payment({ destination: to, asset: token === usdc ? usdcAsset : Asset.native(), amount: units }))
      : await invoke(keys[from], token.contract, 'transfer', addr(d[from]!), addr(to), i128(amount))
    const moved = (await transfers(r)).find((t) => t.to === base)
    need(!!moved && moved.amount === amount && moved.from === d[from], `${label}: the transfer event matches the payment`)
    need(String(moved!.named) === String(number), `${label}: the event carries number ${number}`)
    const id = depositId(moved!.id)
    record(`${label}: paid`, r, { deposit: id })
    return { id, hash: r.hash, amount, sender: d[from]!, token: token.contract, label, named: moved!.named, at: r.at }
  }
  const receiptArgs = (p: Paid, customer: string) => [u64(BigInt(customer)), addr(p.token), i128(p.amount), addr(p.sender), bytes(p.hash), bool(false)]
  const park = async (p: Paid, reason: number, { needsId = false, intake = false } = {}) => {
    await call(`${p.label}: parked`, intake ? 'intake' : 'operator', intake ? 'collect_unclaimed' : 'park', p.id,
      addr(p.token), i128(p.amount), addr(p.sender), bytes(p.hash), u32(reason), p.named === null ? xdr.ScVal.scvVoid() : u64(p.named), bool(needsId))
    outcomes.push({ paid: p, kind: 'unclaimed' })
    const u = await read.unclaimed(p.id)
    need(u?.state === 1 && u.amount === p.amount && u.sender === p.sender && u.reason === reason, `${p.label}: parked record matches the payment`)
  }
  const receipt = async (p: Paid, customer: string, intake = false) => {
    await call(`${p.label}: receipted`, intake ? 'intake' : 'operator', intake ? 'collect' : 'receipt', p.id, ...receiptArgs(p, customer))
    outcomes.push({ paid: p, kind: 'receipt' })
  }
  const sweep = (p: Paid) => call(`${p.label}: swept to the treasury`, 'operator', 'sweep', p.id)

  // Waits until a recorded time has passed on the ledger, then runs the refund. The issuer has no role in the contract.
  async function refund(p: Paid, fn: 'settle' | 'expire', after: bigint, customerId: string | null) {
    await sleep(Math.max(0, Number(after) * 1000 - Date.now()) + 1000)
    for (let i = 0; ; i++) {
      const early = await simulate(d.admin, d.collector, fn, [bytes(p.id)]).then(() => false, (e) => {
        if (e instanceof ContractRefusal && e.code === 26 && i < 20) return true
        throw e
      })
      if (!early) break
      await sleep(3000)
    }
    const r = await call(`${p.label}: refunded by ${fn}`, 'issuer', fn, p.id)
    const back = (await transfers(r)).find((t) => t.from === d.collector)
    need(!!back && back.to === p.sender && back.amount === p.amount, `${p.label}: the refund reached the sender in full`)
    need(String(back!.named) === String(customerId), `${p.label}: the refund event carries customer number ${customerId}`)
    outcomes.find((o) => o.paid === p)!.refund = { hash: r.hash, to: back!.to, customerId }
    await refuse(`${p.label}: second refund`, 20, 'issuer', fn, p.id, [], true)
  }
  const readyAt = async (p: Paid) => (await read.unclaimed(p.id))!.ready_at!

  async function newInvoice(label: string, units: string) {
    const amount = BigInt(units) * UNIT
    let id: string
    do id = String(1_000_000_000 + Math.floor(Math.random() * 8_000_000_000))
    while (await read.invoice(id))
    record(`${label}: invoice ${id} for ${units} USDC created`,
      await invoke(keys.operator, d.collector, 'create_invoice', u64(BigInt(id)), addr(usdc.contract), i128(amount)), { fn: 'create_invoice' })
    d.invoices!.push({ id, label, token: usdc.contract, amount: units, paid: '0', excess: '0' })
    save()
    return id
  }
  const status = async (id: string, expected: string) => {
    const now = invoiceStatus((await read.invoice(id))!)
    need(now === expected, `invoice ${id} is ${expected}, found ${now}`)
    console.log(`       invoice ${id} is ${now}`)
  }

  const flows: Record<string, () => Promise<void>> = {
    async 'contract address'() {
      const p = await pay('W deposit', 'exchange', '12', '1001')
      await receipt(p, '1001')
      await sweep(p)
      await refuse('W deposit: second sweep', 6, 'operator', 'sweep', p.id, [], true)
    },
    async 'classic address'() {
      const p = await pay('M deposit', 'exchange', '7.5', '1002', true)
      await receipt(p, '1002', true)
      await sweep(p)
    },
    async 'no number, claimed by the sender'() {
      const p = await pay('No-number deposit', 'payer', '20', null)
      await park(p, REASON.noId)
      await refuse('No-number deposit: sweep of parked money', 5, 'operator', 'sweep', p.id, [], true)
      await refuseSigner('No-number deposit: claim by another account refused', 'exchange', 'claim', p.id)
      await call('No-number deposit: claimed by the sender', 'payer', 'claim', p.id)
      await refuse('No-number deposit: refund before the window ends', 26, 'issuer', 'settle', p.id)
      await refund(p, 'settle', await readyAt(p), null)
    },
    async 'sent from an exchange'() {
      const p = await pay('Exchange deposit', 'custodian', '35', null)
      await park(p, REASON.noId, { needsId: true })
      await refuse('Exchange deposit: claim without a customer number', 21, 'custodian', 'claim', p.id)
      await call('Exchange deposit: vouched for customer 555001', 'voucher', 'vouch', p.id, addr(muxed(d.custodian!, '555001')))
      await refund(p, 'settle', await readyAt(p), '555001')
    },
    async 'challenged, then approved'() {
      const p = await pay('Challenged deposit', 'payer', '15', null, false, xlmToken)
      await park(p, REASON.noId)
      await call('Challenged deposit: claimed by the sender', 'payer', 'claim', p.id)
      await call('Challenged deposit: challenged by the admin', 'admin', 'challenge', p.id)
      await refuse('Challenged deposit: refund without approval', 27, 'issuer', 'settle', p.id)
      await call('Challenged deposit: approved by the admin', 'admin', 'approve', p.id)
      await refund(p, 'settle', 0n, null)
    },
    async 'unknown number, refunded at expiry'() {
      const p = await pay('Unknown-number deposit', 'payer', '9', '987654321', true)
      await park(p, REASON.unknownId, { intake: true })
      await refuse('Unknown-number deposit: refund before expiry', 26, 'issuer', 'expire', p.id)
      await refund(p, 'expire', (await read.unclaimed(p.id))!.expires_at, null)
    },
    async 'invoice, paid in parts'() {
      const id = await newInvoice('Invoice in parts', '10')
      const first = await pay('Invoice in parts, first payment', 'payer', '4', id)
      await receipt(first, id)
      await status(id, 'part_paid')
      const second = await pay('Invoice in parts, second payment', 'payer', '6', id)
      await receipt(second, id)
      await status(id, 'paid')
      await Promise.all([sweep(first), sweep(second)])
    },
    async 'invoice, overpaid'() {
      const id = await newInvoice('Overpaid invoice', '10')
      const p = await pay('Overpaid invoice', 'exchange', '13', id)
      await receipt(p, id)
      await status(id, 'overpaid')
      const extra = { ...p, id: await read.excessId(p.id), amount: 3n * UNIT, label: 'Overpaid invoice, extra 3 USDC' }
      const u = await read.unclaimed(extra.id)
      need(u?.reason === REASON.excess && u.state === 1 && u.amount === extra.amount && u.sender === p.sender, 'the extra 3 USDC is parked')
      console.log('       the extra 3 USDC is parked for the sender')
      Object.assign(outcomes.find((o) => o.paid === p)!, { part: 10n * UNIT })
      outcomes.push({ paid: extra, kind: 'unclaimed' })
      await sweep(p)
    },
    async 'no number, credited to an invoice'() {
      const [id, p] = await Promise.all([newInvoice('Credited invoice', '25'), pay('Credited deposit', 'payer', '25', null)])
      await park(p, REASON.noId)
      const number = u64(BigInt(id))
      await refuseSigner('Credited deposit: request by another account refused', 'exchange', 'request_credit', p.id, number)
      await refuse('Credited deposit: accepted before a request', 28, 'operator', 'accept_credit', p.id, [number])
      await call('Credited deposit: sender asks to use it for the invoice', 'payer', 'request_credit', p.id, number)
      await refuse('Credited deposit: accepted for a different number', 29, 'operator', 'accept_credit', p.id, [u64(1001n)])
      await call('Credited deposit: accepted', 'operator', 'accept_credit', p.id, number)
      await status(id, 'paid')
      const [u, r] = await Promise.all([read.unclaimed(p.id), read.receipt(p.id)])
      need(u?.state === 5 && r?.amount === p.amount && r.customer === BigInt(id), 'the credited deposit has a receipt under the same id')
      await sweep(p)
      await refuse('Credited deposit: refund after the credit', 31, 'issuer', 'settle', p.id, [], true)
    },
  }

  console.log(`collector ${d.collector}\nwindow ${d.window} s, expiry ${d.expiry} s, so this takes about ${Math.ceil((d.expiry + 60) / 60)} minutes\n`)
  const before = await Promise.all(d.tokens.map((t) => read.position(t.contract)))
  const results = await Promise.allSettled(Object.entries(flows).map(([name, run]) => run().catch((e) => {
    console.log(`FAILED ${name}: ${(e as Error).message.slice(0, 200)}`)
    throw e
  })))

  // Final states come from the contract, so the file never claims more than the ledger shows.
  await Promise.all(outcomes.map(async ({ paid, kind, refund: refunded, part }) => {
    const [r, u] = await Promise.all([read.receipt(paid.id), read.unclaimed(paid.id)])
    d.deposits!.push({
      id: paid.id, label: paid.label, at: paid.at, kind, token: paid.token, amount: toUnits(part ?? paid.amount), sender: paid.sender, payment: paid.hash,
      state: kind === 'unclaimed' ? STATES[u!.state] : r!.swept_at ? 'swept' : 'receipted',
      ...(refunded ? { refund: refunded } : {}),
    })
  }))
  await Promise.all(d.invoices.map(async (i) => {
    const now = await read.invoice(i.id)
    if (now) Object.assign(i, { paid: toUnits(now.paid), excess: toUnits(now.excess) })
  }))
  save()

  const after = await Promise.all(d.tokens.map((t) => read.position(t.contract)))
  console.log()
  let failed = 0
  Object.keys(flows).forEach((name, i) => {
    const r = results[i]
    if (r.status === 'rejected') failed++
    console.log(r.status === 'fulfilled' ? 'ok    ' : 'FAILED', name, r.status === 'rejected' ? `\n       ${(r.reason as Error).message.slice(0, 600)}` : '')
  })
  d.tokens.forEach((t, i) => {
    const p = after[i]
    console.log(`${t.code}: holds ${toUnits(p.balance)}, recorded ${toUnits(p.held)}, not recorded ${toUnits(p.unmatched)}`)
    if (p.unmatched !== before[i].unmatched) {
      failed++
      console.log(`FAILED ${t.code} money without a record changed by ${toUnits(p.unmatched - before[i].unmatched)}`)
    }
  })
  console.log(`fees ${xlm(budget.charged)} XLM, ${Math.round((Date.now() - started) / 1000)} s, saved to ${path}`)
  if (failed) throw new Error(`${failed} part${failed > 1 ? 's' : ''} of the proof run failed`)
})
