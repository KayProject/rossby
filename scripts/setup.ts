// Creates funded testnet accounts, a labelled test dollar and a collector contract, then saves the addresses.
import { readFileSync, writeFileSync } from 'node:fs'
import { Address, Asset, hash, nativeToScVal } from '@stellar/stellar-sdk'
import { Operation, PASSPHRASE, ROLES, RPC_URL, addr, deployedAlready, loadKeys, send, server, uploadCode } from './stellar.ts'

const keys = loadKeys()
const pub = Object.fromEntries(ROLES.map((r) => [r, keys[r].publicKey()])) as Record<(typeof ROLES)[number], string>
const transactions: { label: string; hash: string }[] = []
const step = async <T extends { hash: string } | null>(label: string, p: Promise<T>) => {
  const r = await p
  if (!r) return r
  transactions.push({ label, hash: r.hash })
  console.log(label, r.hash)
  return r
}

await Promise.all(ROLES.map(async (r) => {
  const res = await fetch(`https://friendbot.stellar.org/?addr=${pub[r]}`)
  // An account that already exists is reported as an error, which is fine here.
  if (!res.ok && !(await res.text()).includes('already')) throw new Error(`could not fund ${r}: ${res.status}`)
}))
console.log('accounts funded')

const usdc = new Asset('USDC', pub.issuer)
const wasm = readFileSync('contracts/wasm/rossby_collector.wasm')
const [xlmSac, usdcSac] = [Asset.native().contractId(PASSPHRASE), usdc.contractId(PASSPHRASE)]
await Promise.all([
  ...(['intake', 'treasury', 'exchange'] as const).map((r) =>
    step(`${r} trusts test USDC`, send(keys[r], Operation.changeTrust({ asset: usdc })))),
  deployedAlready(usdcSac).then((done) =>
    done ? null : step('test USDC contract', send(keys.issuer, Operation.createStellarAssetContract({ asset: usdc })))),
  step('collector code uploaded', uploadCode(keys.admin, wasm)),
])
const [deployed] = await Promise.all([
  step('collector deployed', send(keys.admin, Operation.createCustomContract({
    address: new Address(pub.admin),
    wasmHash: hash(wasm),
    constructorArgs: [addr(pub.admin), addr(pub.operator), addr(pub.intake), addr(pub.treasury),
      nativeToScVal([new Address(xlmSac), new Address(usdcSac)])],
  }))),
  step('test USDC issued to the exchange', send(keys.issuer, Operation.payment({ destination: pub.exchange, asset: usdc, amount: '100000' }))),
])
const collector = Address.fromScVal(deployed.value!).toString()
const out = {
  network: 'testnet', rpcUrl: RPC_URL, collector, startLedger: deployed.ledger,
  intake: pub.intake, treasury: pub.treasury, admin: pub.admin, operator: pub.operator, exchange: pub.exchange,
  tokens: [{ code: 'XLM', contract: xlmSac, issuer: null }, { code: 'USDC', contract: usdcSac, issuer: pub.issuer }],
  transactions,
}
writeFileSync('deployments/local.json', JSON.stringify(out, null, 2) + '\n')
console.log('collector', collector, 'latest ledger', (await server.getLatestLedger()).sequence)
