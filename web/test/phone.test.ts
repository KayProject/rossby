import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Stuck, accountOf, appLink, explain, phoneReady } from '../components/public/phone.ts'
import { qr } from '../components/public/qr.ts'

const G = 'GDQP2KPQGKIHYJGXNUIYOMHARUARCA7DJT5FO2FFOOKY3B2WSQHG4W37'
const session = (accounts: string[], methods = ['stellar_signXDR']) => ({ namespaces: { stellar: { accounts, methods } } })
const link = `wc:${'a1'.repeat(32)}@2?expiryTimestamp=1766500000&relay-protocol=irn&symKey=${'b2'.repeat(32)}`

test('the phone option is off without a project id', () => assert.equal(phoneReady(), false))

test('only a testnet account that can sign is used', () => {
  assert.equal(accountOf(session([`stellar:testnet:${G}`])), G)
  assert.equal(accountOf(session([`stellar:pubnet:${G}`])), null)
  assert.equal(accountOf(session([`stellar:testnet:${G}`], ['stellar_signMessage'])), null)
  assert.equal(accountOf(session(['stellar:testnet:nonsense'])), null)
  assert.equal(accountOf({ namespaces: {} }), null)
})

test('the app link carries the whole pairing link, and a code can be drawn of it', () => {
  assert.equal(decodeURIComponent(appLink(link).split('uri=')[1]), link)
  assert.ok(qr(link))
})

test('failures become sentences a person can act on', () => {
  const cases: [unknown, RegExp][] = [
    [{ code: 5000, message: 'User rejected the request' }, /closed the request/],
    [new Error('Please switch to Testnet in Varial Settings and try again'), /then Testnet/],
    [new Error('Request expired. Please try again.'), /five minutes/],
    [new Error('Proposal expired'), /five minutes/],
    [{ message: 'Connection not found. Please reconnect.' }, /another account/],
    [new Error('Failed to publish payload, please try again.'), /send the request to your phone/],
    [{ code: 6000, message: 'User disconnected.' }, /closed the connection/],
    [new Error('Socket stalled when trying to connect'), /Lost the connection/],
    [new Error('No internet connection detected. Please restart your network and try again.'), /offline/],
    [undefined, /couldn’t finish/],
  ]
  for (const [error, expected] of cases) assert.match(explain(error), expected)
})

test('a failed setup names the step that failed', () => {
  const said = (['offline', 'load', 'start', 'reach', 'refused', 'code'] as const).map((step) => explain(new Stuck(step)))
  assert.equal(new Set(said).size, said.length)
  assert.match(said[3], /^Couldn’t reach WalletConnect, the only way Varial’s phone app connects/)
  assert.match(said[5], /pairing code/)
})
