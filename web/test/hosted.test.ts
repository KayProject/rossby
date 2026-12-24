import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createSign, generateKeyPairSync } from 'node:crypto'
import { nativeToScVal, Address } from '@stellar/stellar-sdk'
import { isWebApp } from '../lib/caller.ts'
import { Db } from '../lib/db.ts'
import { Engine } from '../lib/engine.ts'
import { BROWSER, Limit, VISITOR, mayUse, own, spend } from '../lib/guard.ts'
import { history } from '../lib/history.ts'
import { excessId } from '../lib/match.ts'
import { addresses, config, setup, unit } from './fake.ts'

console.error = () => {}
const { collector, usdc, payer, exchange } = addresses

test('a new copy rebuilt from the network matches the old one, and no refund is sent twice', async () => {
  const { chain, db, settleDown } = setup()
  chain.act('create_invoice', [2_000_000_000n, usdc, unit(10)])
  chain.pay()
  await settleDown()
  const refunded = db.all<any>('SELECT * FROM deposits')[0].id
  chain.act('claim', [refunded])
  chain.wait(130)
  await settleDown()
  chain.pay({ amount: 7 })
  chain.pay({ amount: 13, id: 2_000_000_000n })
  await settleDown()
  const waiting = db.all<any>("SELECT * FROM deposits WHERE amount = ?", String(unit(7)))[0].id
  chain.act('claim', [waiting])
  await settleDown()

  const fresh = new Db(':memory:')
  fresh.addCustomers(['1001', '1002'])
  const again = new Engine(fresh, chain, config, () => chain.time * 1000)
  while ((await again.tick()).busy);
  const view = (d: Db) => d.all('SELECT id, original_tx, token, amount, sender, named, state, customer, reason, parent FROM deposits ORDER BY id')
  assert.deepEqual(view(fresh), view(db))
  assert.equal(fresh.get<any[]>('balances')!.every((b) => b.ok), true)

  // Both copies run at once after the waiting time, as they do while a host swaps one for the other.
  chain.wait(130)
  await Promise.all([again.tick(), settleDown()])
  await again.tick()
  assert.equal(fresh.deposit(waiting)!.state, 'refunded')
  assert.equal(chain.log.filter((e) => e.kind === 'collector' && e.name === 'refunded' && e.topics[0] === waiting).length, 1)
  assert.equal(chain.log.filter((e) => e.kind === 'collector' && e.name === 'refunded' && e.topics[0] === refunded).length, 1)
})

test('an exchange known only to the contract still needs a customer number', async () => {
  const { chain, rows, settleDown } = setup()
  chain.custodian = async (a) => (a === payer ? exchange : null)
  chain.pay()
  await settleDown()
  assert.equal(rows()[0].needs_id, 1)
})

test('records whose events are gone are read back from our own calls', async () => {
  const id = 'ab'.repeat(32)
  const tx = 'cd'.repeat(32)
  const bytes = (hex: string) => nativeToScVal(Buffer.from(hex, 'hex'), { type: 'bytes' })
  const addr = (a: string) => new Address(a).toScVal()
  const num = (n: bigint, type: string) => nativeToScVal(n, { type } as never)
  let n = 0
  const op = (ledger: number, fn: string, args: any[], more = {}) => ({
    id: String((BigInt(ledger) << 32n) + BigInt(++n)), type: 'invoke_host_function', transaction_successful: true, transaction_hash: `h${n}`, created_at: '2026-12-24T10:00:00Z',
    parameters: [addr(collector), nativeToScVal(fn, { type: 'symbol' }), ...args].map((v) => ({ value: v.toXDR('base64') })), ...more,
  })
  const records = [
    op(10, 'create_invoice', [num(2_000_000_000n, 'u64'), addr(usdc), num(100n, 'i128')]),
    op(11, 'park', [bytes(id), addr(usdc), num(150n, 'i128'), addr(payer), bytes(tx), num(1n, 'u32'), nativeToScVal(null), nativeToScVal(false)]),
    op(12, 'accept_credit', [bytes(id), num(2_000_000_000n, 'u64')]),
    op(13, 'settle', [bytes(excessId(id))]),
    op(13, 'settle', [bytes(id)], { transaction_successful: false }),
    op(99, 'sweep', [bytes(id)]),
  ]
  const rest = { token: usdc, amount: 50n, sender: payer }
  const events = await history({
    horizonUrl: 'h', collector, accounts: ['one', 'one'], from: 5, to: 20,
    deposit: async (d) => ({ ledger: 20, value: { receipt: null, unclaimed: d === excessId(id) ? (rest as never) : null } }),
    read: async () => ({ _embedded: { records } }),
  })
  assert.deepEqual(events.map((e) => e.kind === 'collector' && [e.name, String(e.topics.at(-1)), e.ledger]), [
    ['invoice_created', '2000000000', 10], ['invoice_changed', '2000000000', 10], ['parked', id, 11], ['credited', id, 12], ['receipted', id, 12],
    ['parked', excessId(id), 12], ['invoice_changed', '2000000000', 12], ['refunded', excessId(id), 13],
  ])
  const left = events.find((e) => e.kind === 'collector' && e.topics[0] === excessId(id)) as any
  assert.deepEqual([left.data.tx, left.data.amount], [tx, 50n])
})

test('limits count one hour, and what one browser started is closed to others', () => {
  const l = new Limit(2)
  l.add('a', 0)
  l.add('a', 1000)
  assert.deepEqual([l.has('a', 2000), l.has('b', 2000), l.has('a', 3_600_001)], [false, true, true])

  const from = (visitor: string, browser: string) => new Request('http://x', { headers: { [VISITOR]: visitor, [BROWSER]: browser } })
  own('tx0', from('1', 'mine'))
  assert.equal(mayUse('tx0', from('2', 'theirs'), true), true, 'a private copy has no owners')
  process.env.ROSSBY_SHARED = '1'
  try {
    own('tx1', from('1', 'mine'))
    own('tx1', from('2', 'theirs'))
    assert.deepEqual([mayUse('tx1', from('9', 'mine'), false), mayUse('tx1', from('1', 'theirs'), true), mayUse('tx2', from('1', 'x'), false)], [true, false, false])
    for (let i = 0; i < 10; i++) spend('invoice', from('7', 'a'))
    assert.throws(() => spend('invoice', from('7', 'b')), /hourly limit/)
    spend('invoice', from('8', 'a'))
  } finally {
    delete process.env.ROSSBY_SHARED
  }
})

test('only a token Vercel signed for this site is accepted', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const site = { issuer: 'i', audience: 'a', project: 'p' }
  const load = async () => [{ ...publicKey.export({ format: 'jwk' }), kid: 'k' }] as never
  const make = (claims: object, key = privateKey) => {
    const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
    const text = `${part({ alg: 'RS256', kid: 'k' })}.${part({ iss: 'i', aud: 'a', project_id: 'p', environment: 'production', exp: 100, ...claims })}`
    return `${text}.${createSign('RSA-SHA256').update(text).sign(key).toString('base64url')}`
  }
  const other = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey
  const ask = (t: string, now = 50) => isWebApp(t, site, load, now)
  assert.equal(await ask(make({})), true)
  assert.deepEqual(await Promise.all([ask(make({ project_id: 'q' })), ask(make({ environment: 'preview' })), ask(make({}), 200), ask(make({}, other)), ask('junk')]), [false, false, false, false, false])
})
