import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Db } from '../lib/db.ts'
import { Engine, retryDelayMs } from '../lib/engine.ts'
import { decide, excessId, namedId } from '../lib/match.ts'
import type { ChainInvoice } from '../lib/chain.ts'
import { FakeChain, G, addresses, config, setup, unit } from './fake.ts'

console.error = () => {}
const { payer, exchange, intake, collector, usdc, xlm } = addresses
const kinds = (db: Db, id: string) => db.steps(id).map((s) => s.kind)
const problem = (db: Db, code = 'USDC') => db.get<any[]>('balances')!.find((b) => b.token === code)

test('a payment is matched or parked with the right reason', () => {
  const inv = (o: Partial<ChainInvoice> = {}): ChainInvoice => ({ token: usdc, amount: 100n, paid: 0n, excess: 0n, cancelled: false, created_at: 0n, ...o })
  const table: [string, Parameters<typeof decide>[0], string][] = [
    ['no number', { named: null, token: usdc, knownCustomer: false, invoice: null }, 'no_id'],
    ['known customer', { named: '1001', token: usdc, knownCustomer: true, invoice: null }, 'receipt 1001'],
    ['unknown customer', { named: '4040', token: usdc, knownCustomer: false, invoice: null }, 'unknown_id'],
    ['zero', { named: '0', token: usdc, knownCustomer: false, invoice: null }, 'unknown_id'],
    ['open invoice', { named: '1000000000', token: usdc, knownCustomer: false, invoice: inv() }, 'receipt 1000000000'],
    ['part paid invoice', { named: '1000000000', token: usdc, knownCustomer: false, invoice: inv({ paid: 99n }) }, 'receipt 1000000000'],
    ['missing invoice', { named: '1000000001', token: usdc, knownCustomer: false, invoice: null }, 'unknown_id'],
    ['paid invoice', { named: '1000000001', token: usdc, knownCustomer: false, invoice: inv({ paid: 100n }) }, 'invoice_closed'],
    ['cancelled invoice', { named: '1000000001', token: usdc, knownCustomer: false, invoice: inv({ cancelled: true }) }, 'invoice_closed'],
    ['invoice in another token', { named: '1000000001', token: xlm, knownCustomer: false, invoice: inv() }, 'wrong_token'],
  ]
  for (const [name, input, want] of table) {
    const d = decide(input)
    assert.equal(d.to === 'receipt' ? `receipt ${d.customer}` : d.reason, want, name)
  }
})

test('only a u64 or text that is exactly a number names a customer', () => {
  assert.equal(namedId(1001n), '1001')
  assert.equal(namedId((1n << 64n) - 1n), '18446744073709551615')
  assert.equal(namedId('1001'), '1001')
  for (const v of [null, undefined, '', 'hello', ' 1001', '01001', '1e5', '-4', '18446744073709551616', new Uint8Array(32), '9'.repeat(28), 5, {}]) assert.equal(namedId(v), null)
})

test('retry gaps double up to ten minutes', () => {
  assert.deepEqual([1, 2, 3, 20].map(retryDelayMs), [5_000, 10_000, 20_000, 600_000])
})

test('a known customer payment is receipted and swept, by either route', async () => {
  const { chain, settleDown, rows, db } = setup()
  chain.pay({ id: 1001n, amount: 25 })
  chain.pay({ id: '1002', amount: 5, to: intake })
  await settleDown()
  assert.deepEqual(rows().map((r) => [r.state, r.route, r.customer]), [['swept', 'contract', '1001'], ['swept', 'intake', '1002']])
  assert.deepEqual(kinds(db, rows()[0].id), ['arrived', 'receipted', 'swept'])
  assert.equal(chain.balance('treasury', usdc), unit(30))
  assert.deepEqual(chain.landed.toSorted(), ['collect', 'receipt', 'sweep', 'sweep'])
})

test('our own transfers are never taken for deposits', async () => {
  const { chain, settleDown, rows } = setup()
  chain.pay({ to: intake })
  chain.pay()
  await settleDown()
  chain.wait(700)
  await settleDown()
  assert.equal(rows().length, 2)
  assert.deepEqual(rows().map((r) => r.state), ['refunded', 'refunded'])
})

test('the same event read twice, and long histories read in pages, count once', async () => {
  const { chain, settleDown, rows } = setup()
  for (let i = 0; i < 7; i++) chain.pay({ id: 1001n, amount: 1 })
  chain.pageSize = 2
  await settleDown()
  chain.repeatEvents = true
  chain.next()
  await settleDown()
  assert.equal(rows().length, 7)
  assert.equal(chain.landed.filter((f) => f === 'receipt').length, 7)
  assert.equal(chain.balance('treasury', usdc), unit(7))
})

test('an overpaid invoice splits into a receipt and a parked rest', async () => {
  const { chain, settleDown, rows, db } = setup()
  chain.act('create_invoice', [1_000_000_005n, usdc, unit(100)])
  const tx = chain.pay({ id: 1_000_000_005n, amount: 130 })
  await settleDown()
  const [main, rest] = rows()
  assert.deepEqual([main.state, main.amount, rest.state, rest.reason, rest.amount], ['swept', String(unit(100)), 'parked', 'excess', String(unit(30))])
  assert.equal(rest.id, excessId(main.id))
  assert.deepEqual([rest.parent, rest.original_tx, rest.named], [main.id, tx, '1000000005'])
  const inv = db.invoice('1000000005')!
  assert.deepEqual([inv.paid, inv.excess], [String(unit(100)), String(unit(30))])
  assert.equal(problem(db).ok, true)
  chain.pay({ id: 1_000_000_005n, amount: 1 })
  await settleDown()
  assert.equal(rows().at(-1).reason, 'invoice_closed')
})

test('money from a custodian is held until its customer number is known', async () => {
  const { chain, settleDown, rows, db } = setup()
  chain.pay({ from: exchange, amount: 60 })
  await settleDown()
  chain.wait(700)
  await settleDown()
  assert.deepEqual([rows()[0].state, rows()[0].needs_id], ['parked', 1], 'not refunded to the shared account')
  const M = 'MBDLRAAEYR5PKIHW7X6R6WEJDKRBQCBXJPAR5AKWVESF3TVN3KQHYAAAAAAAAAAAALDAHQ'
  chain.act('vouch', [rows()[0].id, M])
  await settleDown()
  assert.deepEqual([rows()[0].state, rows()[0].refund_to], ['claimed', M])
  chain.wait(140)
  await settleDown()
  assert.equal(rows()[0].state, 'refunded')
  assert.deepEqual(kinds(db, rows()[0].id), ['arrived', 'parked', 'claimed', 'refunded'])
})

test('an account that registers as a custodian is treated as one from then on', async () => {
  const { chain, settleDown, rows } = setup()
  chain.act('register_custodian', [payer, G('voucher')])
  chain.pay()
  await settleDown()
  assert.equal(rows()[0].needs_id, 1)
})

test('claims made by anyone appear with their transactions, then settle or wait for approval', async () => {
  const { chain, settleDown, rows, db } = setup()
  chain.pay({ amount: 10 })
  chain.pay({ amount: 900 })
  await settleDown()
  const [small, large] = rows()
  const hashes = [chain.act('claim', [small.id]).hash, chain.act('claim', [large.id]).hash]
  await settleDown()
  assert.deepEqual([small, large].map((d) => db.steps(d.id).at(-1)!.tx), hashes)
  assert.equal(chain.landed.includes('settle'), false)
  chain.wait(140)
  await settleDown()
  assert.deepEqual(rows().map((r) => r.state), ['refunded', 'claimed'])
  chain.act('approve', [large.id])
  await settleDown()
  assert.deepEqual(rows().map((r) => r.state), ['refunded', 'refunded'])
  assert.deepEqual(kinds(db, large.id), ['arrived', 'parked', 'claimed', 'approved', 'refunded'])
})

test('a challenge delays a refund until expiry', async () => {
  const { chain, settleDown, rows } = setup()
  chain.pay()
  await settleDown()
  chain.act('claim', [rows()[0].id])
  chain.act('challenge', [rows()[0].id])
  chain.wait(200)
  await settleDown()
  assert.equal(rows()[0].state, 'challenged')
  chain.wait(450)
  await settleDown()
  assert.equal(rows()[0].state, 'refunded')
  assert.equal(chain.landed.at(-1), 'expire')
})

test('a payment without a real sending account is kept aside, not retried and not a gap', async () => {
  const { chain, settleDown, rows, db } = setup()
  chain.pay({ from: 'BAAD6DBUX6J22DMZOHIEZTEQ64CVCHEDRKWZONFEUL5Q26QD7R76RGR4TU', id: 1001n })
  await settleDown()
  assert.deepEqual([rows()[0].state, rows()[0].blocked], ['seen', 1])
  assert.match(rows()[0].error, /by hand/)
  assert.deepEqual(chain.tried, [])
  assert.equal(problem(db).ok, true)
})

test('an unexplained gap stops sweeping that token until it is gone', async () => {
  const { chain, settleDown, rows, db } = setup()
  chain.balances.set(`${collector} ${usdc}`, unit(5))
  chain.pay({ id: 1001n })
  chain.pay({ id: 1001n, token: xlm })
  await settleDown()
  assert.deepEqual(rows().map((r) => r.state), ['receipted', 'swept'])
  assert.equal(problem(db).ok, false)
  assert.match(problem(db).problem, /holds 5 USDC more/)
  chain.balances.set(`${collector} ${usdc}`, chain.balance(collector, usdc) - unit(8))
  await settleDown()
  assert.match(problem(db).problem, /holds 3 USDC less/)
  chain.balances.set(`${collector} ${usdc}`, chain.balance(collector, usdc) + unit(3))
  await settleDown()
  assert.equal(rows()[0].state, 'swept')
})

test('a reading from a node that lags behind is not taken for a gap', async () => {
  const { chain, engine, settleDown, db } = setup()
  chain.pay({ id: 1001n })
  const [old, ledger] = [await chain.position(usdc), chain.ledger]
  await engine.tick()
  const real = chain.position.bind(chain)
  chain.position = async (t) => (t === usdc ? { value: old.value, ledger } : real(t))
  await engine.tick()
  assert.equal(problem(db).ok, true)
  chain.position = real
  await settleDown()
})

test('payments too old to read are reported', async () => {
  const { chain, settleDown, db } = setup()
  chain.pay({ id: 1001n })
  chain.next(50)
  chain.oldest = chain.ledger
  await settleDown()
  assert.match(db.get<any>('watcher').error, /too old to read/)
  assert.equal(problem(db).ok, false)
})

test('nothing is sent while the contract is paused', async () => {
  const { chain, settleDown, rows, db } = setup()
  chain.isPaused = true
  chain.pay({ id: 1001n })
  await settleDown()
  assert.deepEqual([rows()[0].state, chain.tried.length, db.get('paused')], ['seen', 0, true])
  chain.isPaused = false
  await settleDown()
  assert.equal(rows()[0].state, 'swept')
})

test('an outage is retried with growing gaps and never loses the payment', async () => {
  const { chain, engine, settleDown, rows } = setup()
  chain.pay({ id: 1001n })
  chain.before = () => { throw new TypeError('fetch failed https://secret.example') }
  await engine.tick()
  await engine.tick()
  assert.deepEqual([rows()[0].attempts, chain.tried.length], [1, 1], 'waits before trying again')
  assert.equal(rows()[0].error, 'The Stellar network did not answer. This will be tried again.')
  chain.before = undefined
  chain.wait(10)
  await settleDown()
  assert.deepEqual([rows()[0].state, rows()[0].error], ['swept', null])
})

test('an invoice that closes while a payment is being recorded parks the payment', async () => {
  const { chain, settleDown, rows } = setup()
  chain.act('create_invoice', [1_000_000_005n, usdc, unit(10)])
  chain.pay({ id: 1_000_000_005n })
  chain.before = (fn) => {
    if (fn !== 'receipt') return
    chain.before = undefined
    chain.invoices.get('1000000005')!.cancelled = true
  }
  await settleDown()
  assert.deepEqual([rows()[0].state, rows()[0].reason], ['parked', 'invoice_closed'])
})

test('a requested credit is accepted for a customer or an open invoice and then swept', async () => {
  const { chain, settleDown, rows, db } = setup()
  chain.act('create_invoice', [1_000_000_007n, usdc, unit(15)])
  chain.pay({ amount: 10 })
  chain.pay({ amount: 20, from: exchange })
  await settleDown()
  const [a, b] = rows()
  chain.act('request_credit', [a.id, 1001n])
  chain.act('request_credit', [b.id, 1_000_000_007n])
  await settleDown()
  const after = rows()
  assert.deepEqual(after.slice(0, 2).map((r) => [r.state, r.customer, r.reason]), [['swept', '1001', 'no_id'], ['swept', '1000000007', 'no_id']])
  assert.deepEqual(kinds(db, a.id), ['arrived', 'parked', 'credit_requested', 'receipted', 'credited', 'swept'])
  const extra = db.deposit(excessId(b.id))!
  assert.deepEqual([extra.reason, extra.amount, extra.needs_id], ['excess', String(unit(5)), 1])
  assert.equal(chain.balance('treasury', usdc), unit(25))
  assert.equal(problem(db).ok, true)
})

test('a credit to a number we cannot use is left with the reason, then still refunds', async () => {
  const { chain, settleDown, rows } = setup()
  chain.act('create_invoice', [1_000_000_008n, xlm, unit(15)])
  chain.pay()
  await settleDown()
  chain.act('request_credit', [rows()[0].id, 4242n])
  await settleDown()
  assert.match(rows()[0].error, /4242, but no customer or invoice has it/)
  chain.act('request_credit', [rows()[0].id, 1_000_000_008n])
  await settleDown()
  assert.match(rows()[0].error, /different token/)
  assert.equal(chain.tried.includes('accept_credit'), false)
  chain.wait(700)
  await settleDown()
  assert.deepEqual([rows()[0].state, rows()[0].error], ['refunded', null])
})

test('a number changed between reading and accepting is never credited to the old one', async () => {
  const { chain, settleDown, rows } = setup()
  chain.pay()
  await settleDown()
  const id = rows()[0].id
  chain.act('request_credit', [id, 1001n])
  chain.before = (fn) => {
    if (fn !== 'accept_credit') return
    chain.before = undefined
    chain.act('request_credit', [id, 1002n])
  }
  await settleDown()
  assert.deepEqual([rows()[0].state, rows()[0].customer], ['swept', '1002'])
  assert.deepEqual([chain.tried.filter((f) => f === 'accept_credit').length, chain.landed.filter((f) => f === 'accept_credit').length], [2, 1])
})

// Each step: how to reach it, and the call during which the process dies.
const deaths: [call: string, arrange: (c: FakeChain) => void, prepare: ((c: FakeChain, id: string) => void) | null, end: string][] = [
  ['receipt', (c) => c.pay({ id: 1001n }), null, 'swept'],
  ['collect', (c) => c.pay({ id: 1001n, to: intake }), null, 'swept'],
  ['park', (c) => c.pay(), null, 'parked'],
  ['collect_unclaimed', (c) => c.pay({ to: intake }), null, 'parked'],
  ['sweep', (c) => c.pay({ id: 1001n }), null, 'swept'],
  ['settle', (c) => c.pay(), (c, id) => { c.act('claim', [id]); c.wait(140) }, 'refunded'],
  ['expire', (c) => c.pay(), (c) => c.wait(700), 'refunded'],
  ['accept_credit', (c) => c.pay(), (c, id) => c.act('request_credit', [id, 1001n]), 'swept'],
]
for (const [call, arrange, prepare, end] of deaths) {
  for (const landed of [true, false]) {
    test(`a process that dies during ${call}, ${landed ? 'after' : 'before'} it lands, neither repeats nor skips it`, async () => {
      const dir = mkdtempSync(path.join(tmpdir(), 'rossby-'))
      const file = path.join(dir, 'x.db')
      try {
        const { chain, engine, settleDown, rows } = setup(new Db(file))
        arrange(chain)
        if (prepare) {
          await settleDown()
          prepare(chain, rows()[0].id)
        }
        const died = new Promise<void>((resolve) => {
          const hang = (fn: string) => {
            if (fn !== call) return
            chain.after = chain.before = undefined
            resolve()
            return new Promise<void>(() => {})
          }
          if (landed) chain.after = hang
          else {
            const real = chain.call.bind(chain)
            chain.call = async (role, fn, args) => {
              if (fn !== call) return real(role, fn, args)
              chain.call = real
              resolve()
              return new Promise(() => {})
            }
          }
        })
        void engine.tick().catch(() => {})
        await died
        // A second process opens the same file once the dead one's lock has run out.
        const again = new Engine(new Db(file), chain, config, () => chain.time * 1000)
        assert.equal((await again.tick()).ran, false, 'the lock still holds')
        chain.wait(65)
        for (let i = 0; i < 10; i++) if (!(await again.tick()).busy) break
        const row = again.db.deposit(rows()[0].id)!
        assert.equal(row.state, end)
        assert.equal(chain.landed.filter((f) => f === call).length, 1)
        const steps = again.db.steps(row.id)
        assert.equal(steps.length, new Set(steps.map((s) => s.kind)).size)
        assert.ok(steps.every((s) => /^[0-9a-f]{64}$/.test(s.tx)))
        assert.equal(steps.at(-1)!.kind, end, 'the step that was cut off is in the timeline with its hash')
        assert.equal(problem(again.db).ok, true)
        const paidOut = chain.balance('treasury', usdc) + chain.balance(payer, usdc)
        assert.equal(paidOut, end === 'parked' || end === 'refunded' ? (end === 'refunded' ? 0n : -unit(10)) : 0n)
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    })
  }
}
