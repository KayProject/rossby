// The verifier must fail when a file names the wrong transaction or contract. Runs offline on a small made-up ledger.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Keypair, StrKey, xdr } from '@stellar/stellar-sdk'
import { addr, bytes, type Deployment } from './stellar.ts'
import { verify, type Operation, type Sources } from './verify.ts'

const account = () => Keypair.random().publicKey()
const contractId = (n: number) => StrKey.encodeContract(Buffer.alloc(32, n))
const hex = (n: number) => Buffer.alloc(32, n).toString('hex')
const [collector, token, other] = [contractId(1), contractId(2), contractId(3)]
const [admin, operator, intake, treasury, exchange, payer, issuer] = Array.from({ length: 7 }, account)
const [code, deposit, payment, park, refund] = [10, 11, 12, 13, 14].map(hex)
const at = '2026-12-23T12:00:00.000Z'

const file = (): Deployment => ({
  network: 'testnet', rpcUrl: '', collector, wasmHash: code, startLedger: 1, admin, operator, intake, treasury, exchange, payer, window: 60, expiry: 120,
  tokens: [{ code: 'USDC', contract: token, issuer, limit: '1000' }],
  transactions: [
    { label: 'paid', hash: payment, at, deposit },
    { label: 'parked', hash: park, at, fn: 'park', deposit },
    { label: 'refunded', hash: refund, at, fn: 'settle', deposit },
  ],
  deposits: [{ id: deposit, label: 'deposit', at, kind: 'unclaimed', token, amount: '5', sender: payer, payment, state: 'refunded', refund: { hash: refund, to: payer, customerId: null } }],
  refusals: [{ label: 'second refund', at, error: 'AlreadyRefunded', code: 20, repeat: { source: payer, fn: 'settle', deposit } }],
})

const calls = (source: string, fn: string, from?: string, to?: string): Operation[] => [{
  transaction_successful: true, source_account: source, created_at: at, type: 'invoke_host_function',
  parameters: [addr(collector), xdr.ScVal.scvSymbol(fn), bytes(deposit)].map((v) => ({ value: v.toXDR('base64') })),
  asset_balance_changes: from ? [{ from, to: to!, amount: '5.0000000', asset_code: 'USDC' }] : [],
}]
const ledger: Record<string, Operation[]> = {
  [payment]: calls(payer, 'transfer', payer, collector), [park]: calls(operator, 'park'), [refund]: calls(issuer, 'settle', collector, payer),
}
// Answers only for the real contract, as the network would.
const sources = (d: Deployment): Sources => {
  const only = <T>(value: T) => async () => {
    if (d.collector !== collector) throw new Error('contract not found')
    return value
  }
  const unit = 10_000_000n
  return {
    operations: async (hash) => ledger[hash] ?? null,
    codeHash: only(code),
    refusal: only(20),
    read: {
      config: only({ admin, operator, intake, treasury, tokens: [token], limits: [1000n * unit], window: 60n, expiry: 120n }),
      position: only({ balance: 0n, held: 0n, unmatched: 0n, receipted: 0n, swept: 0n, parked: 5n * unit, refunded: 5n * unit, credited: 0n }),
      unclaimed: only({ token, amount: 5n * unit, sender: payer, tx: Buffer.from(payment, 'hex'), state: 4 }),
      receipt: only(null), invoice: only(null), custodian: only(null), excessId: only(''),
    } as unknown as Sources['read'],
  }
}
const problems = async (change: (d: Deployment) => void) => {
  const d = file()
  change(d)
  return (await verify(d, sources(d))).filter((c) => c.problem).map((c) => c.name)
}

test('a correct file passes every check', async () => assert.deepEqual(await problems(() => {}), []))

test('a hash the network does not know fails', async () => {
  assert.deepEqual(await problems((d) => { d.transactions[1].hash = hex(99) }), ['parked 63636363'])
})

test('a real hash under the wrong label fails', async () => {
  assert.equal((await problems((d) => { d.transactions[1].hash = refund })).length, 1)
})

test('a wrong refund or payment hash fails', async () => {
  assert.deepEqual(await problems((d) => { d.deposits![0].refund!.hash = payment }), ['refund of deposit'])
  assert.ok((await problems((d) => { d.deposits![0].payment = refund })).includes('payment behind deposit'))
})

test('a wrong contract id fails', async () => {
  const failed = await problems((d) => { d.collector = other })
  for (const name of ['contract code', 'contract settings', 'USDC books', 'record of deposit', 'refund of deposit']) assert.ok(failed.includes(name), name)
})

test('a wrong sender, amount or repeatable refusal fails', async () => {
  assert.ok((await problems((d) => { d.deposits![0].sender = exchange })).includes('payment behind deposit'))
  assert.ok((await problems((d) => { d.deposits![0].amount = '6' })).includes('payment behind deposit'))
  assert.deepEqual(await problems((d) => { d.refusals![0].code = 5 }), ['still refused: second refund'])
})
