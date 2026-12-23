// The snapshot hashes are of grids that independent QR readers decoded back to the same text.
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { qr } from '../components/public/qr.ts'

const ADDRESS = 'G' + 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.repeat(2).slice(0, 55)
const PAIRING = `wc:${'0123456789abcdef'.repeat(4)}@2?expiryTimestamp=1766500000&relay-protocol=irn&symKey=${'fedcba9876543210'.repeat(4)}`
// Most bytes each version holds, from version 4 up.
const CAPACITY = [62, 84, 106, 122, 152, 180, 213, 251, 287, 331, 362, 412, 450]
const version = (text: string) => (qr(text)!.length - 17) / 4
const hash = (text: string) => createHash('sha256').update(qr(text)!.map((row) => row.map(Number).join('')).join('\n')).digest('hex')

test('known-good grids do not change', () => {
  assert.equal(hash(ADDRESS), '6a7d5a3a7702a64844a435b93458e2f41bf9bcbb63d43066f09edcfd39ccfefb')
  assert.equal(hash('a'.repeat(62)), '353a8f35e848ea19d64b4a741de26ab9cb5e93bd1095f461d47207d2936b004c')
  assert.equal(hash(PAIRING), 'd4170ff8c86952607d80f20230d1e3efbb90d7f3ad302628c9500d46f4ecf472')
  assert.equal(hash(PAIRING + '&methods=wc_sessionPropose'), 'd0dedd22836e480ce84cf6809210b1c0ade009b1d9582b3b5eefeab284de4088')
  assert.equal(hash('a'.repeat(450)), '05f6ecd6230d69d5fd61b8626b206e74d4ad18ab1b60a7bbdc45d1818dec5dbe')
})

test('capital letters and digits stay at version 4 up to 90 characters', () => {
  assert.equal(version('A'), 4)
  assert.equal(version('A'.repeat(90)), 4)
  assert.equal(version('A'.repeat(91)), 6)
})

test('other text takes the smallest version that fits', () => {
  CAPACITY.forEach((most, i) => {
    assert.equal(version('a'.repeat(most)), i + 4)
    if (i + 1 < CAPACITY.length) assert.equal(version('a'.repeat(most + 1)), i + 5)
  })
  assert.equal(version('é'.repeat(31)), 4)
  assert.equal(version('é'.repeat(32)), 5)
})

test('empty or oversized text gives null', () => {
  assert.equal(qr(''), null)
  assert.equal(qr('a'.repeat(451)), null)
  assert.equal(qr('é'.repeat(226)), null)
})

test('every version is square with finders, timing lines and a matching version field', () => {
  const finder = ['1111111', '1000001', '1011101', '1011101', '1011101', '1000001', '1111111']
  CAPACITY.forEach((most, i) => {
    const grid = qr('a'.repeat(most))!
    const size = grid.length
    assert.ok(grid.every((row) => row.length === size && row.every((cell) => typeof cell === 'boolean')))
    for (const [top, left] of [[0, 0], [0, size - 7], [size - 7, 0]])
      assert.deepEqual(grid.slice(top, top + 7).map((row) => row.slice(left, left + 7).map(Number).join('')), finder)
    for (let n = 8; n < size - 8; n++) assert.ok(grid[6][n] === (n % 2 === 0) && grid[n][6] === (n % 2 === 0))
    if (i + 4 < 7) return
    let field = 0
    for (let n = 17; n >= 0; n--) {
      const [a, b] = [Math.floor(n / 3), size - 11 + (n % 3)]
      assert.equal(grid[a][b], grid[b][a])
      field = field * 2 + Number(grid[a][b])
    }
    assert.equal(field >> 12, i + 4)
  })
})
