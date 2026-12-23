import { test } from 'node:test'
import assert from 'node:assert/strict'
import { accountOf, appLink, explain, phoneReady } from '../components/public/phone.ts'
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
    [new Error('Please switch to Testnet in Varial Settings and try again'), /choose Testnet/],
    [new Error('Request expired. Please try again.'), /five minutes/],
    [new Error('Proposal expired'), /five minutes/],
    [{ message: 'Connection not found. Please reconnect.' }, /another account/],
    [new Error('Failed to publish payload, please try again.'), /reach WalletConnect/],
    [{ code: 6000, message: 'User disconnected.' }, /closed the connection/],
    [undefined, /couldn’t finish/],
  ]
  for (const [error, expected] of cases) assert.match(explain(error), expected)
})
