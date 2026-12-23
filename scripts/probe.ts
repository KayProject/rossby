// Pays customer 1001 four ways and prints the customer number the network reports for each payment.
import { readFileSync, writeFileSync } from 'node:fs'
import { Asset, Memo, MuxedAccount, Account, encodeMuxedContractAddress, nativeToScVal, scValToNative } from '@stellar/stellar-sdk'
import { Operation, addr, i128, invoke, loadKeys, send, server } from './stellar.ts'

const d = JSON.parse(readFileSync('deployments/local.json', 'utf8'))
const { exchange } = loadKeys()
const from = exchange.publicKey()
const customer = '1001'
const W = encodeMuxedContractAddress(d.collector, customer)
const M = new MuxedAccount(new Account(d.intake, '0'), customer).accountId()
const [xlm, usdc] = d.tokens
console.log('W', W, '\nM', M)

const paid: [string, { hash: string; ledger: number }][] = []
paid.push(['W, XLM', await invoke(exchange, xlm.contract, 'transfer', addr(from), addr(W), i128(50_000_000n))])
paid.push(['W, USDC', await invoke(exchange, usdc.contract, 'transfer', addr(from), addr(W), i128(120_000_000n))])
paid.push(['M, USDC', await send(exchange, Operation.payment({ destination: M, asset: new Asset('USDC', usdc.issuer), amount: '7.5' }))])
paid.push(['G + memo, XLM', await send(exchange, Operation.payment({ destination: d.intake, asset: Asset.native(), amount: '3' }), (b) => b.addMemo(Memo.id(customer)))])

const topic = nativeToScVal('transfer', { type: 'symbol' }).toXDR('base64')
const res = await server.getEvents({
  startLedger: paid[0][1].ledger,
  filters: [d.collector, d.intake].map((to: string) => ({
    type: 'contract' as const, contractIds: d.tokens.map((t: { contract: string }) => t.contract), topics: [[topic, '*', addr(to).toXDR('base64'), '*']],
  })),
  limit: 100,
})
const seen: Record<string, string | undefined> = {}
for (const [label, p] of paid) {
  const e = res.events.find((x) => x.txHash === p.hash)
  seen[label] = e?.id
  console.log(label.padEnd(14), p.hash, e ? scValToNative(e.value) : 'NO EVENT', e?.id ?? '')
}
writeFileSync('.demo/payments.json', JSON.stringify(seen, null, 2))
