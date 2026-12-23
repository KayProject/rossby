import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Db, openDb } from '../lib/db.ts'
import { fromUnits, toUnits } from '../lib/money.ts'
import { inTurn } from '../lib/queue.ts'
import { C } from './fake.ts'

const dir = mkdtempSync(path.join(tmpdir(), 'rossby-db-'))
after(() => rmSync(dir, { recursive: true, force: true }))

test('amounts convert exactly both ways', () => {
  for (const s of ['0', '5', '0.0000001', '12.5', '922337203685.4775807']) assert.equal(fromUnits(toUnits(s)), s)
  assert.equal(fromUnits(-15_000_000n), '-1.5')
  for (const s of ['', '-1', '1e5', '1.', '.5', '0.00000001', '1,000', '922337203685.4775808', ' 1']) assert.throws(() => toUnits(s), s)
})

test('a lock is held by one owner until it runs out', () => {
  const file = path.join(dir, 'lease.db')
  const [a, b] = [new Db(file), new Db(file)]
  assert.equal(a.claimLease('tick', 'a', 1000, 0), true)
  assert.equal(b.claimLease('tick', 'b', 1000, 999), false)
  assert.equal(a.renewLease('tick', 'a', 1000, 500), true)
  assert.equal(b.claimLease('tick', 'b', 1000, 1501), true)
  assert.equal(a.renewLease('tick', 'a', 1000, 1502), false, 'the old owner cannot take it back')
  a.releaseLease('tick', 'a')
  assert.equal(a.claimLease('tick', 'a', 1000, 1503), false, 'nor release the new one')
  a.close()
  b.close()
})

test('a failed write leaves nothing behind', () => {
  const db = new Db(':memory:')
  assert.throws(() => db.tx(() => {
    db.set('cursor', 'x')
    throw new Error('stop')
  }))
  assert.equal(db.get('cursor'), undefined)
})

test('each collector gets its own file, and the first is left alone', () => {
  const file = path.join(dir, 'rossby.db')
  const first = openDb(file, C('one'))
  first.set('mark', 1)
  first.close()
  const second = openDb(file, C('two'))
  assert.equal(second.get('mark'), undefined)
  second.set('mark', 2)
  second.close()
  for (const [c, mark] of [['one', 1], ['two', 2]] as const) {
    const db = openDb(file, C(c))
    assert.equal(db.get('mark'), mark)
    db.close()
  }
})

test('jobs for one key run one after another, also across two connections, and a failure does not block the next', async () => {
  const file = path.join(dir, 'queue.db')
  const [a, b] = [new Db(file), new Db(file)]
  let running = 0, most = 0
  const job = (fail = false) => async () => {
    most = Math.max(most, ++running)
    await new Promise((r) => setTimeout(r, 15))
    running--
    if (fail) throw new Error('no')
    return 'done'
  }
  const results = await Promise.allSettled([inTurn(a, 'k', job()), inTurn(b, 'k', job(true)), inTurn(a, 'k', job()), inTurn(b, 'k', job())])
  assert.deepEqual(results.map((r) => r.status), ['fulfilled', 'rejected', 'fulfilled', 'fulfilled'])
  assert.equal(most, 1)
  // Another process shows up only as a held lock.
  a.claimLease('key:other', 'elsewhere', 300)
  const t = Date.now()
  await inTurn(a, 'other', job())
  assert.ok(Date.now() - t >= 290)
  a.close()
  b.close()
})
