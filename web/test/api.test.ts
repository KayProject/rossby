// Calls the real route handlers with a fake network.
import { registerHooks } from 'node:module'
import { after, before, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { Account, Asset, Keypair, encodeMuxedAccount, encodeMuxedAccountToAddress, Networks, Operation, TransactionBuilder, nativeToScVal } from '@stellar/stellar-sdk'
import { ContractError } from '../lib/errors.ts'
import { makeProof } from '../lib/proof.ts'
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
  build: await load('tx/build'), submit: await load('tx/submit'), pay: await load('tx/pay'),
}
const ORIGIN = 'http://127.0.0.1:4320'
const { collector, usdc, payer, exchange } = addresses
let s: ReturnType<typeof setup>

const server = Keypair.random()
const sender = Keypair.random()
const privately = async (run: () => Promise<void>) => {
  process.env.ROSSBY_PRIVATE = '1'
  try {
    await run()
  } finally {
    delete process.env.ROSSBY_PRIVATE
  }
}

before(() => {
  delete process.env.ROSSBY_PRIVATE
  delete process.env.ROSSBY_FIXTURES
})
beforeEach(() => {
  s = setup()
  const d = {
    ...config, network: 'testnet', rpcUrl: '', horizonUrl: '', admin: G('admin'), operator: G('operator'), treasury: G('treasury'),
    exchange: G('old'), payer, custodian: exchange, voucher: G('voucher'), window: 120, expiry: 600,
    tokens: config.tokens.map((t) => ({ ...t, issuer: null, limit: '500' })),
  }
  Object.assign(s.chain, { key: () => server, buildPayment: async (...a: any[]) => JSON.stringify([a[0], a[1], a[2].code, a[3]]), custodian: async (a: string) => (a === exchange ? G('voucher') : null), build: async (...a: unknown[]) => JSON.stringify(a, (_k, v) => (typeof v === 'bigint' ? String(v) : v)) })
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

test('every route that writes refuses other sites', async () => {
  const calls: [string, Record<string, any>, unknown][] = [
    ['pay', routes.pay, { account: payer, token: 'XLM', amount: '1' }], ['actions', routes.actions, { action: 'settle', deposit: 'a'.repeat(64) }],
    ['invoices', routes.invoices, { token: 'USDC', amount: '5', note: '' }], ['cancel', routes.cancel, { key: 'a'.repeat(64) }],
    ['build', routes.build, { action: 'claim', deposit: 'a'.repeat(64), account: payer }], ['submit', routes.submit, { xdr: '' }],
  ]
  for (const [name, route, body] of calls) {
    for (const origin of ['https://evil.example', 'null', '', 'http://127.0.0.1:9999']) {
      assert.equal((await post(route, body, { origin }, '1000000001')).status, 403, `${name} from ${origin}`)
    }
  }
  assert.deepEqual(s.chain.tried, [])
})

test('bad input gets a plain sentence and a 4xx', async () => {
  const id = 'a'.repeat(64)
  const bad: [Record<string, any>, unknown, number][] = [
    [routes.pay, '{', 400], [routes.pay, '[]', 400], [routes.pay, 'null', 400], [routes.pay, { account: payer }, 400],
    ...[5, '-5', '0.0', '1e9', '0.00000001'].map((amount): [Record<string, any>, unknown, number] => [routes.pay, { account: payer, token: 'XLM', amount }, 400]),
    [routes.pay, { account: payer, token: 'BTC', amount: '1' }, 400], [routes.pay, { account: 'nope', token: 'XLM', amount: '1' }, 400],
    [routes.pay, { account: payer, token: 'XLM', amount: '1', number: '0' }, 400], [routes.pay, { account: payer, token: 'XLM', amount: '1', number: 7 }, 400],
    [routes.invoices, { token: 'BTC', amount: '5' }, 400], [routes.invoices, { token: 'USDC', amount: '0.00000001' }, 400],
    [routes.actions, { action: 'claim', deposit: id }, 403], [routes.actions, { action: 'sweep', deposit: id }, 400],
    [routes.actions, { action: 'settle', deposit: '../x' }, 400], [routes.actions, { action: 'settle', deposit: id }, 404],
    [routes.actions, { action: 'constructor', deposit: id }, 400], [routes.build, { action: 'approve', deposit: id, account: payer }, 404],
    [routes.build, { action: 'vouch', deposit: id, account: payer }, 400], [routes.build, { action: 'credit', deposit: id, customerId: 1001, account: payer }, 400],
    [routes.build, { action: 'credit', deposit: id, customerId: '18446744073709551616', account: payer }, 400],
    [routes.build, { action: 'claim', deposit: id, account: 'nope' }, 400], [routes.build, { action: 'register_custodian', account: payer }, 400],
    [routes.pay, `{"x":"${'y'.repeat(70_000)}"}`, 413],
  ]
  for (const [route, body, status] of bad) {
    const r = await post(route, body)
    assert.equal(r.status, status, JSON.stringify(body).slice(0, 80))
    assert.match(r.body.error, /^[A-Z].*\.$/)
  }
  assert.equal((await post(routes.pay, {}, { 'content-type': 'text/plain' })).status, 415)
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
  const r = await post(routes.actions, { action: 'settle', deposit })
  assert.deepEqual([r.status, r.body], [500, { error: 'Something went wrong here. Please try again.' }])
  s.chain.before = () => { throw new ContractError(7) }
  assert.deepEqual((await post(routes.actions, { action: 'settle', deposit })).body, { error: 'The contract is paused.' })
})

// Signs whatever the server prepared, as a wallet would, and sends it back.
const signed = async (key: Keypair, body: object) => {
  const made = await post(routes.build, { ...body, account: key.publicKey() })
  if (made.status !== 200) return made
  const tx = TransactionBuilder.fromXDR(made.body.xdr, Networks.TESTNET)
  tx.sign(key)
  return post(routes.submit, { xdr: tx.toXDR() })
}
const parked = async (from = sender.publicKey(), amount = 700) => {
  const tx = s.chain.pay({ from, amount })
  await s.settleDown()
  return (await get(routes.deposit, '', tx)).body.deposits[0]
}

test('a payment is approved or held only with the signature of the account that sent it', async () => {
  const d = await parked()
  s.chain.act('claim', [d.id])
  await s.settleDown()
  for (const action of ['approve', 'challenge']) {
    const asked = await post(routes.actions, { action, deposit: d.id })
    assert.deepEqual([asked.status, asked.body.error], [403, 'Connect the wallet that sent this payment, then sign to approve or hold it.'])
  }
  const thief = Keypair.random()
  assert.equal((await signed(thief, { action: 'approve', deposit: d.id })).status, 403)

  const proof = { account: sender.publicKey(), action: 'approve', deposit: d.id } as const
  const sign = (xdr: string, ...keys: Keypair[]) => {
    const tx = TransactionBuilder.fromXDR(xdr, Networks.TESTNET)
    keys.forEach((k) => tx.sign(k))
    return tx.toXDR()
  }
  const good = makeProof(server, proof)
  const old = new TransactionBuilder(new Account(server.publicKey(), '-1'), { fee: '100', networkPassphrase: Networks.TESTNET, timebounds: { minTime: 0, maxTime: 1000 } })
    .addOperation(Operation.manageData({ source: sender.publicKey(), name: 'Rossby: approve refund', value: d.id })).build()
  const refused = {
    'no signature': good,
    'another signature': sign(good, thief),
    'a proof for the thief': sign(makeProof(server, { ...proof, account: thief.publicKey() }), thief),
    'a proof nobody asked us for': sign(makeProof(thief, proof), sender),
    'an old proof': sign(old.toXDR(), server, sender),
  }
  for (const [name, xdr] of Object.entries(refused)) assert.ok([400, 403].includes((await post(routes.submit, { xdr })).status), name)
  assert.equal(s.db.deposit(d.id)!.approved, 0)
  assert.equal(TransactionBuilder.fromXDR(good, Networks.TESTNET) instanceof Object && (TransactionBuilder.fromXDR(good, Networks.TESTNET) as any).sequence, '0')

  assert.equal((await signed(sender, { action: 'challenge', deposit: d.id })).status, 200)
  assert.equal(s.db.deposit(d.id)!.state, 'challenged')
  assert.equal((await signed(sender, { action: 'approve', deposit: d.id })).status, 200)
  assert.equal(s.db.deposit(d.id)!.approved, 1)
  const paid = await post(routes.actions, { action: 'settle', deposit: d.id })
  assert.deepEqual([paid.status, paid.body.deposit.state, paid.body.deposit.timeline.at(-1).tx], [200, 'refunded', paid.body.hash])
})

test('a private copy approves without a signature, and still signs nothing for a sender', () => privately(async () => {
  const d = await parked()
  for (const [action, more] of [['claim', {}], ['credit', { customerId: '1001' }], ['vouch', { customerId: '5' }]] as const) {
    assert.equal((await post(routes.actions, { action, deposit: d.id, ...more })).status, 403, action)
  }
  assert.equal((await post(routes.actions, { action: 'approve', deposit: d.id })).status, 200)
}))

test('payments are listed for their sender', async () => {
  const d = await parked(payer, 12.5)
  assert.deepEqual([d.state, d.amount, d.token, d.unclaimed.reason, d.unclaimed.creditTo], ['parked', '12.5', 'USDC', 'no_id', null])
  const other = await parked(sender.publicKey(), 3)
  const ids = async (query: string) => (await get(routes.deposits, query)).body.deposits.map((x: { id: string }) => x.id)
  for (const view of ['', '&view=unclaimed', '&view=all']) {
    assert.deepEqual(await ids(`?sender=${d.sender}${view}`), [d.id])
    assert.deepEqual(await ids(`?sender=${other.sender}${view}`), [other.id])
  }
  assert.deepEqual(await ids(`?sender=G${'A'.repeat(55)}`), [])
  assert.equal((await get(routes.deposits, '?sender=nobody')).status, 400)
  assert.equal((await get(routes.overview, '?wallet=nobody')).status, 400)
  assert.deepEqual((await get(routes.overview, `?wallet=${d.sender}`)).body.counts, { unclaimed: 1, claimed: 0, refunded: 0, swept: 0 })
})

test('a shared site lists nothing until a wallet is named, and a direct link still opens', async () => {
  const d = await parked()
  const made = (await post(routes.invoices, { token: 'XLM', amount: '4', wallet: payer })).body
  for (const query of ['', '?view=unclaimed', '?view=all']) assert.deepEqual((await get(routes.deposits, query)).body.deposits, [])
  assert.deepEqual((await get(routes.invoices)).body.invoices, [])
  const { counts, balances, intake } = (await get(routes.overview)).body
  assert.deepEqual([counts, balances, intake], [{ unclaimed: 0, claimed: 0, refunded: 0, swept: 0 }, [], addresses.intake])
  assert.equal((await get(routes.deposit, '', d.id)).body.deposits[0].id, d.id)
  assert.equal((await get(routes.deposit, '', d.originalTx)).body.deposits[0].id, d.id)
  assert.equal((await get(routes.invoice, '', made.id)).body.id, made.id)
  await privately(async () => {
    assert.equal((await get(routes.deposits)).body.deposits.length, 1)
    assert.equal((await get(routes.invoices)).body.invoices.length, 1)
    assert.equal((await get(routes.overview)).body.counts.unclaimed, 1)
  })
})

test('an invoice is listed only for the account that made it, also after the disk is cleared', async () => {
  const make = async (wallet?: string) => post(routes.invoices, { token: 'XLM', amount: '1', wallet })
  const mine = async (wallet: string) => (await get(routes.invoices, `?wallet=${wallet}`)).body.invoices.map((i: any) => i.id).sort()
  assert.equal((await make()).status, 400)
  assert.equal((await make('nobody')).status, 400)
  const a = [(await make(payer)).body.id, (await make(payer)).body.id].sort()
  const b = [(await make(exchange)).body.id]
  assert.equal(new Set([...a, ...b]).size, 3)
  assert.deepEqual([await mine(payer), await mine(exchange), await mine(G('stranger'))], [a, b, []])
  const rows = s.db.all<any>('SELECT id, token, amount, created_at, confirmed FROM invoices')
  s.db.run('DELETE FROM invoices')
  assert.deepEqual(await mine(payer), [])
  for (const i of rows) s.db.run('INSERT INTO invoices (id, token, amount, created_at, confirmed) VALUES (?, ?, ?, ?, ?)', i.id, i.token, i.amount, i.created_at, i.confirmed)
  assert.deepEqual([await mine(payer), await mine(exchange)], [a, b])
})

test('a payment is prepared to the intake account, with its number in the address', async () => {
  const ask = async (more = {}) => JSON.parse((await post(routes.pay, { account: payer, token: 'XLM', amount: '12.5', ...more })).body.xdr)
  assert.deepEqual(await ask(), [payer, addresses.intake, 'XLM', '12.5'])
  assert.deepEqual(await ask({ number: '1000000001' }), [payer, encodeMuxedAccountToAddress(encodeMuxedAccount(addresses.intake, '1000000001')), 'XLM', '12.5'])
})

test('a shared site cancels an invoice only for the browser that created it, and keeps no notes', async () => {
  const [mine, other] = [await post(routes.invoices, { token: 'XLM', amount: '1', note: 'private', wallet: payer }), await post(routes.invoices, { token: 'XLM', amount: '2', wallet: payer })]
  assert.equal(mine.body.note, '')
  assert.deepEqual((await get(routes.invoices, `?wallet=${payer}`)).body.invoices.map((i: any) => 'cancelKey' in i), [false, false])
  assert.equal((await post(routes.cancel, {}, {}, mine.body.id)).status, 400)
  assert.equal((await post(routes.cancel, { key: other.body.cancelKey }, {}, mine.body.id)).status, 403)
  assert.equal((await post(routes.cancel, { key: mine.body.cancelKey }, {}, mine.body.id)).body.status, 'cancelled')
})

test('an invoice is created, paid in part, and then cannot be cancelled', () => privately(async () => {
  const made = await post(routes.invoices, { token: 'USDC', amount: '100', note: 'Studio day' })
  assert.deepEqual([made.status, made.body.status, made.body.note, made.body.payTo[0]], [200, 'open', 'Studio day', 'W'])
  s.chain.pay({ id: BigInt(made.body.id), amount: 40 })
  await s.settleDown()
  const now = (await get(routes.invoice, '', made.body.id)).body
  assert.deepEqual([now.status, now.paid, now.deposits.length, now.note], ['part_paid', '40', 1, 'Studio day'])
  assert.equal((await post(routes.cancel, {}, {}, made.body.id)).status, 409)
  const other = await post(routes.invoices, { token: 'XLM', amount: '1' })
  assert.equal((await post(routes.cancel, {}, {}, other.body.id)).body.status, 'cancelled')
}))

test('an invoice whose reply was lost still appears once, with its note', () => privately(async () => {
  s.chain.after = () => { throw new TypeError('socket closed') }
  assert.equal((await post(routes.invoices, { token: 'USDC', amount: '9', note: 'Kept' })).status, 500)
  assert.equal((await get(routes.invoices)).body.invoices.length, 0)
  s.chain.after = undefined
  await s.settleDown()
  assert.deepEqual((await get(routes.invoices)).body.invoices.map((i: any) => [i.note, i.amount, i.status]), [['Kept', '9', 'open']])
}))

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
    'a payment in another token': make([Operation.payment({ destination: addresses.intake, asset: new Asset('USDC', payer), amount: '1' })]).toXDR(),
    'an unsigned payment': make([Operation.payment({ destination: addresses.intake, asset: Asset.native(), amount: '1' })], false).toXDR(),
    'two operations': make([claim, Operation.bumpSequence({ bumpTo: '9' })]).toXDR(),
    'an operator call': make([operation(collector, 'sweep', [id])]).toXDR(),
    'an unsigned call': make([claim], false).toXDR(),
    'a fee bump': bump.toXDR(),
    'not a transaction': 'AAAA',
  }
  for (const [name, xdr] of Object.entries(refused)) {
    const r = await post(routes.submit, { xdr })
    assert.deepEqual([r.status, r.body.error], [400, 'Only a payment to Rossby or one signed step on its contract can be sent here.'], name)
  }
  assert.equal(sent.length, 0)
  const ok = await post(routes.submit, { xdr: make([claim]).toXDR() })
  assert.equal(ok.status, 200)
  assert.match(ok.body.hash, /^[0-9a-f]{64}$/)
  assert.equal(s.db.deposit(id)!.state, 'claimed')
  ;(s.chain as any).submit = async () => ({ hash: 'ab'.repeat(32) })
  const to = encodeMuxedAccountToAddress(encodeMuxedAccount(addresses.intake, '7'))
  const paid = await post(routes.submit, { xdr: make([Operation.payment({ destination: to, asset: Asset.native(), amount: '1' })]).toXDR() })
  assert.deepEqual([paid.status, paid.body.hash], [200, 'ab'.repeat(32)])
})

test('sample answers cover every state and reason, and match the live shape', async () => {
  s.chain.pay()
  await s.settleDown()
  const live = (await get(routes.deposits, `?sender=${payer}`)).body.deposits[0]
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
