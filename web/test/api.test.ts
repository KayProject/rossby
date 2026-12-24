// Calls the real route handlers with a fake network.
import { registerHooks } from 'node:module'
import { after, before, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { Account, Asset, Keypair, Networks, Operation, TransactionBuilder, nativeToScVal } from '@stellar/stellar-sdk'
import { ContractError } from '../lib/errors.ts'
import { operation } from '../lib/stellar.ts'
import { C, G, addresses, config, setup } from './fake.ts'

registerHooks({
  resolve: (name, ctx, next) => next(name.startsWith('@/') ? new URL(`../${name.slice(2)}.ts`, import.meta.url).href : name, ctx),
})
console.error = () => {}
const service = await import('../lib/service.ts')
const load = async (p: string) => (await import(`../app/api/${p}/route.ts`)) as Record<string, (req: Request, ctx?: unknown) => Promise<Response>>
const routes = {
  overview: await load('overview'), deposits: await load('deposits'), deposit: await load('deposits/[id]'), invoices: await load('invoices'),
  invoice: await load('invoices/[id]'), cancel: await load('invoices/[id]/cancel'), actions: await load('actions'),
  build: await load('tx/build'), submit: await load('tx/submit'), pay: await load('demo/pay'),
}
const ORIGIN = 'http://127.0.0.1:4320'
const { collector, usdc, payer, exchange } = addresses
let s: ReturnType<typeof setup>

before(() => {
  process.env.ROSSBY_DEMO = '1'
  delete process.env.ROSSBY_FIXTURES
})
beforeEach(() => {
  s = setup()
  const d = {
    ...config, network: 'testnet', rpcUrl: '', horizonUrl: '', admin: G('admin'), operator: G('operator'), treasury: G('treasury'),
    exchange: G('old'), payer, custodian: exchange, voucher: G('voucher'), window: 120, expiry: 600,
    tokens: config.tokens.map((t) => ({ ...t, issuer: null, limit: '500' })),
  }
  Object.assign(s.chain, { custodian: async (a: string) => (a === exchange ? G('voucher') : null), build: async (...a: unknown[]) => JSON.stringify(a, (_k, v) => (typeof v === 'bigint' ? String(v) : v)) })
  service.useContext({ d, db: s.db, chain: s.chain as never, engine: s.engine })
})
after(() => service.useContext(undefined))

const post = async (route: Record<string, any>, body: unknown, headers: Record<string, string> = {}, id?: string) => {
  const req = new Request(`${ORIGIN}/api`, {
    method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body),
  })
  const r: Response = await route.POST(req, { params: Promise.resolve({ id }) })
  return { status: r.status, body: (await r.json()) as any }
}
const get = async (route: Record<string, any>, query = '', id?: string) => {
  const r: Response = await route.GET(new Request(`${ORIGIN}/api${query}`), { params: Promise.resolve({ id }) })
  return { status: r.status, body: (await r.json()) as any }
}

test('server-key routes refuse other sites, and everything outside the demo', async () => {
  const calls: [string, Record<string, any>, unknown][] = [
    ['pay', routes.pay, { kind: 'no_id' }], ['actions', routes.actions, { action: 'settle', deposit: 'a'.repeat(64), as: 'demo' }],
    ['invoices', routes.invoices, { token: 'USDC', amount: '5', note: '' }], ['cancel', routes.cancel, {}],
  ]
  for (const [name, route, body] of calls) {
    for (const origin of ['https://evil.example', 'null', '', 'http://127.0.0.1:9999']) {
      assert.equal((await post(route, body, { origin }, '1000000001')).status, 403, `${name} from ${origin}`)
    }
    process.env.ROSSBY_DEMO = '0'
    const r = await post(route, body, {}, '1000000001')
    process.env.ROSSBY_DEMO = '1'
    assert.deepEqual([r.status, r.body], [403, { error: 'This is only available in the demo.' }], name)
  }
  assert.equal((await post(routes.submit, { xdr: '' }, { origin: 'https://evil.example' })).status, 403)
  assert.deepEqual(s.chain.tried, [])
})

test('bad input gets a plain sentence and a 4xx', async () => {
  const id = 'a'.repeat(64)
  const bad: [Record<string, any>, unknown, number][] = [
    [routes.pay, '{', 400], [routes.pay, '[]', 400], [routes.pay, 'null', 400], [routes.pay, { kind: 'steal' }, 400],
    [routes.pay, { kind: 'no_id', amount: 5 }, 400], [routes.pay, { kind: 'no_id', amount: '-5' }, 400], [routes.pay, { kind: 'no_id', amount: '0.0' }, 400],
    [routes.pay, { kind: 'no_id', amount: '1e9' }, 400], [routes.pay, { kind: 'no_id', amount: '99999' }, 400], [routes.pay, { kind: 'invoice' }, 400],
    [routes.pay, { kind: 'invoice', invoice: '7' }, 400], [routes.pay, { kind: 'invoice', invoice: '1000000009' }, 404],
    [routes.invoices, { token: 'BTC', amount: '5' }, 400], [routes.invoices, { token: 'USDC', amount: '0.00000001' }, 400],
    [routes.invoices, { token: 'USDC', amount: '5', note: 'x'.repeat(141) }, 400],
    [routes.actions, { action: 'claim', deposit: id }, 400], [routes.actions, { action: 'sweep', deposit: id, as: 'demo' }, 400],
    [routes.actions, { action: 'claim', deposit: '../x', as: 'demo' }, 400], [routes.actions, { action: 'claim', deposit: id, as: 'demo' }, 404],
    [routes.actions, { action: 'vouch', deposit: id, as: 'demo' }, 400], [routes.actions, { action: 'credit', deposit: id, customerId: 1001, as: 'demo' }, 400],
    [routes.actions, { action: 'credit', deposit: id, customerId: '18446744073709551616', as: 'demo' }, 400],
    [routes.actions, { action: 'constructor', deposit: id, as: 'demo' }, 400],
    [routes.build, { action: 'claim', deposit: id, account: 'nope' }, 400], [routes.build, { action: 'register_custodian', account: payer }, 400],
    [routes.pay, `{"kind":"no_id","x":"${'y'.repeat(70_000)}"}`, 413],
  ]
  for (const [route, body, status] of bad) {
    const r = await post(route, body)
    assert.equal(r.status, status, JSON.stringify(body).slice(0, 80))
    assert.match(r.body.error, /^[A-Z].*\.$/)
  }
  assert.equal((await post(routes.pay, { kind: 'no_id' }, { 'content-type': 'text/plain' })).status, 415)
  assert.equal((await get(routes.deposits, '?view=mine')).status, 400)
  assert.equal((await get(routes.deposit, '', 'zz')).status, 400)
  assert.equal((await get(routes.deposit, '', id)).status, 404)
  assert.equal((await get(routes.invoice, '', '1000000001')).status, 404)
  assert.deepEqual(s.chain.tried, [])
})

test('a refusal or a failure never shows internals', async () => {
  s.chain.pay()
  await s.settleDown()
  const deposit = s.rows()[0].id
  const secret = Keypair.random().secret()
  s.chain.before = () => { throw new Error(`boom ${secret} at https://rpc.example`) }
  const r = await post(routes.actions, { action: 'claim', deposit, as: 'demo' })
  assert.deepEqual([r.status, r.body], [500, { error: 'Something went wrong here. Please try again.' }])
  s.chain.before = () => { throw new ContractError(7) }
  assert.deepEqual((await post(routes.actions, { action: 'claim', deposit, as: 'demo' })).body, { error: 'The contract is paused.' })
})

test('demo actions run and answer with the updated deposit', async () => {
  const tx = s.chain.pay({ amount: 12.5 })
  await s.settleDown()
  const found = await get(routes.deposit, '', tx)
  const d = found.body.deposits[0]
  assert.deepEqual([d.state, d.amount, d.token, d.unclaimed.reason, d.unclaimed.creditTo], ['parked', '12.5', 'USDC', 'no_id', null])
  const credit = await post(routes.actions, { action: 'credit', deposit: d.id, customerId: '1001', as: 'demo' })
  assert.equal(credit.body.deposit.unclaimed.creditTo, '1001')
  const claim = await post(routes.actions, { action: 'claim', deposit: d.id, as: 'demo' })
  assert.deepEqual([claim.body.deposit.state, claim.body.deposit.unclaimed.creditTo], ['claimed', null])
  assert.equal(claim.body.deposit.timeline.at(-1).tx, claim.body.hash)
  assert.equal((await get(routes.deposits, '?view=unclaimed')).body.deposits.length, 1)
  assert.deepEqual((await get(routes.deposits, `?sender=${d.sender}`)).body.deposits.map((x: { id: string }) => x.id), [d.id])
  assert.deepEqual((await get(routes.deposits, `?sender=G${'A'.repeat(55)}`)).body.deposits, [])
  assert.equal((await get(routes.deposits, '?sender=nobody')).status, 400)
  assert.deepEqual((await get(routes.overview)).body.counts, { unclaimed: 0, claimed: 1, refunded: 0, swept: 0 })
  const again = await post(routes.actions, { action: 'claim', deposit: d.id, as: 'demo' })
  assert.deepEqual([again.status, again.body.error], [409, 'This payment has already been claimed.'])
})

test('an invoice is created, paid in part, and then cannot be cancelled', async () => {
  const made = await post(routes.invoices, { token: 'USDC', amount: '100', note: 'Studio day' })
  assert.deepEqual([made.status, made.body.status, made.body.note, made.body.payTo[0]], [200, 'open', 'Studio day', 'W'])
  s.chain.pay({ id: BigInt(made.body.id), amount: 40 })
  await s.settleDown()
  const now = (await get(routes.invoice, '', made.body.id)).body
  assert.deepEqual([now.status, now.paid, now.deposits.length, now.note], ['part_paid', '40', 1, 'Studio day'])
  assert.equal((await post(routes.cancel, {}, {}, made.body.id)).status, 409)
  const other = await post(routes.invoices, { token: 'XLM', amount: '1' })
  assert.equal((await post(routes.cancel, {}, {}, other.body.id)).body.status, 'cancelled')
})

test('an invoice whose reply was lost still appears once, with its note', async () => {
  s.chain.after = () => { throw new TypeError('socket closed') }
  assert.equal((await post(routes.invoices, { token: 'USDC', amount: '9', note: 'Kept' })).status, 500)
  assert.equal((await get(routes.invoices)).body.invoices.length, 0)
  s.chain.after = undefined
  await s.settleDown()
  assert.deepEqual((await get(routes.invoices)).body.invoices.map((i: any) => [i.note, i.amount, i.status]), [['Kept', '9', 'open']])
})

test('wallet transactions are built only for the right account', async () => {
  s.chain.pay({ from: exchange })
  s.chain.pay()
  await s.settleDown()
  const [held, own] = s.rows()
  const ask = (action: string, account: string, more = {}) => post(routes.build, { action, account, ...more })
  assert.equal((await ask('claim', G('stranger'), { deposit: own.id })).status, 403)
  assert.equal((await ask('credit', G('voucher'), { deposit: held.id, customerId: '1001' })).status, 403, 'the voucher cannot ask for a credit')
  assert.equal((await ask('vouch', payer, { deposit: held.id, customerId: '88' })).status, 403)
  assert.deepEqual(JSON.parse((await ask('claim', payer, { deposit: own.id })).body.xdr), [payer, 'claim', [own.id]])
  assert.deepEqual(JSON.parse((await ask('credit', payer, { deposit: own.id, customerId: '1001' })).body.xdr), [payer, 'request_credit', [own.id, '1001']])
  const vouch = JSON.parse((await ask('vouch', G('voucher'), { deposit: held.id, customerId: '88' })).body.xdr)
  assert.deepEqual(vouch, [G('voucher'), 'vouch', [held.id, service.withNumber(exchange, '88')]])
  assert.equal(vouch[2][1][0], 'M')
  assert.deepEqual(JSON.parse((await ask('register_custodian', exchange, { voucher: G('voucher') })).body.xdr), [exchange, 'register_custodian', [exchange, G('voucher')]])
})

test('only one signed, allowed call to our own contract can be submitted', async () => {
  s.chain.pay()
  await s.settleDown()
  const id = s.rows()[0].id
  const key = Keypair.random()
  const make = (ops: any[], sign = true) => {
    const b = new TransactionBuilder(new Account(key.publicKey(), '1'), { fee: '100', networkPassphrase: Networks.TESTNET }).setTimeout(60)
    ops.forEach((o) => b.addOperation(o))
    const tx = b.build()
    if (sign) tx.sign(key)
    return tx
  }
  const claim = operation(collector, 'claim', [id])
  const sent: string[] = []
  ;(s.chain as any).submit = async (tx: any) => (sent.push(tx.toXDR()), s.chain.act('claim', [id]))
  const bump = TransactionBuilder.buildFeeBumpTransaction(key, '200', make([claim]), Networks.TESTNET)
  bump.sign(key)
  const refused = {
    'another contract': make([operation(C('other'), 'claim', [id])]).toXDR(),
    'a token transfer': make([Operation.invokeContractFunction({ contract: usdc, function: 'transfer', args: [nativeToScVal(1)] })]).toXDR(),
    'a payment': make([Operation.payment({ destination: payer, asset: Asset.native(), amount: '1' })]).toXDR(),
    'two operations': make([claim, Operation.bumpSequence({ bumpTo: '9' })]).toXDR(),
    'an operator call': make([operation(collector, 'sweep', [id])]).toXDR(),
    'an unsigned call': make([claim], false).toXDR(),
    'a fee bump': bump.toXDR(),
    'not a transaction': 'AAAA',
  }
  for (const [name, xdr] of Object.entries(refused)) {
    const r = await post(routes.submit, { xdr })
    assert.deepEqual([r.status, r.body.error], [400, 'Only one signed step on our own contract can be sent here.'], name)
  }
  assert.equal(sent.length, 0)
  const ok = await post(routes.submit, { xdr: make([claim]).toXDR() })
  assert.equal(ok.status, 200)
  assert.match(ok.body.hash, /^[0-9a-f]{64}$/)
  assert.equal(s.db.deposit(id)!.state, 'claimed')
})

test('sample answers cover every state and reason, and match the live shape', async () => {
  s.chain.pay()
  await s.settleDown()
  const live = (await get(routes.deposits)).body.deposits[0]
  const liveOverview = (await get(routes.overview)).body
  process.env.ROSSBY_FIXTURES = '1'
  try {
    const all = (await get(routes.deposits)).body.deposits
    const sample = all.find((d: any) => d.unclaimed)
    assert.deepEqual(Object.keys(live).sort(), Object.keys(sample).sort())
    assert.deepEqual(Object.keys(live.unclaimed).sort(), Object.keys(sample.unclaimed).sort())
    assert.deepEqual(Object.keys(liveOverview).sort(), Object.keys((await get(routes.overview)).body).sort())
    assert.equal(new Set(all.map((d: any) => d.state)).size, 9)
    assert.equal(new Set(all.flatMap((d: any) => d.unclaimed?.reason ?? [])).size, 5)
    assert.equal(new Set((await get(routes.invoices)).body.invoices.map((i: any) => i.status)).size, 5)
  } finally {
    delete process.env.ROSSBY_FIXTURES
  }
})
