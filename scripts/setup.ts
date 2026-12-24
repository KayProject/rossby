// Creates funded testnet accounts, a labelled test dollar and a collector contract, then saves the addresses.
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { Address, Asset, contract, hash, nativeToScVal, xdr } from '@stellar/stellar-sdk'
import {
  HORIZON_URL, Operation, PASSPHRASE, ROLES, ROOT, RPC_URL, addr, budget, deployedAlready, deploymentPath, fund, i128, invoke, loadKeys, main, send, server,
  u64, uploadCode, writeDeployment, xlm, type Deployment, type Role, type Sent, type Transaction_,
} from './stellar.ts'

const { values: args } = parseArgs({
  options: {
    name: { type: 'string', default: 'local' },
    // Short times for trying it out. A live service would use a day and thirty days.
    window: { type: 'string', default: '120' },
    expiry: { type: 'string', default: '600' },
    // Refunds at or above these amounts need approval.
    'xlm-limit': { type: 'string', default: '1000' },
    'usdc-limit': { type: 'string', default: '1000' },
    'max-xlm': { type: 'string', default: '6000' },
    // 64 hex characters that fix the contract's address, so a later run finds the same contract instead of making another.
    salt: { type: 'string' },
    force: { type: 'boolean', default: false },
  },
})

const whole = (name: string, text: string, least: number) => {
  const n = Number(text)
  if (!Number.isSafeInteger(n) || n < least) throw new Error(`--${name} must be a whole number of at least ${least}`)
  return n
}

// The address a contract gets from its creator and salt.
function addressFor(creator: string, salt: Buffer): string {
  const preimage = xdr.HashIdPreimage.envelopeTypeContractId(new xdr.HashIdPreimageContractId({
    networkId: Buffer.from(hash(Buffer.from(PASSPHRASE))),
    contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(new xdr.ContractIdPreimageFromAddress({ address: new Address(creator).toScAddress(), salt })),
  }))
  return Address.contract(Buffer.from(hash(preimage.toXDR()))).toString()
}

// The ledger in which `creator` made its first contract.
async function createdIn(creator: string): Promise<number> {
  const res = await fetch(`${HORIZON_URL}/accounts/${creator}/operations?order=asc&limit=200`)
  if (!res.ok) throw new Error(`could not read when the contract was made (${res.status})`)
  const { _embedded } = await res.json() as { _embedded: { records: { id: string; function?: string }[] } }
  const made = _embedded.records.find((o) => /CreateContract/.test(o.function ?? ''))
  if (!made) throw new Error('could not find when the contract was made')
  return Number(BigInt(made.id) >> 32n)
}

await main(async () => {
  const path = deploymentPath(args.name)
  if (existsSync(path) && !args.force) throw new Error(`${path} already exists. Pass --force to replace it, or --name to use another file.`)
  const window = whole('window', args.window, 60)
  const expiry = whole('expiry', args.expiry, 2 * window)
  const limits = [args['xlm-limit'], args['usdc-limit']].map((l, i) => BigInt(whole(i ? 'usdc-limit' : 'xlm-limit', l, 1)) * 10_000_000n)
  budget.allow(Number(args['max-xlm']))

  const wasm = readFileSync(join(ROOT, 'contracts/wasm/rossby_collector.wasm'))
  const inputs = contract.Spec.fromWasm(wasm).getFunc('__constructor').inputs.length
  if (inputs !== 8) throw new Error(`contracts/wasm holds a contract whose constructor takes ${inputs} values, not 8. Build the current contract first.`)

  if (args.salt && !/^[0-9a-f]{64}$/.test(args.salt)) throw new Error('--salt must be 64 hex characters')
  const salt = args.salt ? Buffer.from(args.salt, 'hex') : undefined
  const keys = loadKeys()
  const pub = Object.fromEntries(ROLES.map((r) => [r, keys[r].publicKey()])) as Record<Role, string>
  const transactions: Transaction_[] = []
  const step = async <T extends Sent | null>(label: string, work: Promise<T>, fn?: string) => {
    const r = await work
    if (!r) return r
    transactions.push({ label, hash: r.hash, at: r.at, ...(fn ? { fn } : {}) })
    console.log(label.padEnd(36), r.hash)
    return r
  }

  await server.getHealth().catch((e: Error) => {
    throw new Error(`Could not reach Stellar RPC at ${RPC_URL} (${e.message}). Check your connection, or STELLAR_RPC_URL if you set it.`)
  })
  await fund(Object.values(pub))
  console.log('accounts funded')

  const usdc = new Asset('USDC', pub.issuer)
  const [xlmSac, usdcSac] = [Asset.native().contractId(PASSPHRASE), usdc.contractId(PASSPHRASE)]
  const holds = async (role: Role) => {
    const res = await fetch(`${HORIZON_URL}/accounts/${pub[role]}`)
    if (!res.ok) throw new Error(`could not read the ${role} account (${res.status})`)
    const account = await res.json() as { balances: { asset_code?: string; asset_issuer?: string; balance: string }[] }
    return account.balances.find((b) => b.asset_code === 'USDC' && b.asset_issuer === pub.issuer)?.balance
  }
  const expected = salt && addressFor(pub.admin, salt)
  const existing = expected && await deployedAlready(expected) ? expected : null
  await Promise.all([
    ...(['intake', 'treasury', 'exchange', 'payer', 'custodian'] as const).map(async (role) => {
      const balance = await holds(role)
      if (balance === undefined) await step(`${role} trusts test USDC`, send(keys[role], Operation.changeTrust({ asset: usdc })))
      if (['exchange', 'payer', 'custodian'].includes(role) && Number(balance ?? 0) < 10_000)
        await step(`test USDC issued to the ${role}`, send(keys.issuer, Operation.payment({ destination: pub[role], asset: usdc, amount: '100000' })))
    }),
    deployedAlready(usdcSac).then((done) =>
      done ? null : step('test USDC contract', send(keys.issuer, Operation.createStellarAssetContract({ asset: usdc })))),
    existing ? null : step('collector code uploaded', uploadCode(keys.admin, wasm)),
  ])

  const wasmHash = Buffer.from(hash(wasm))
  const deployed = existing ? null : (await step('collector deployed', send(keys.admin, Operation.createCustomContract({
    address: new Address(pub.admin),
    wasmHash,
    ...(salt ? { salt } : {}),
    constructorArgs: [
      addr(pub.admin), addr(pub.operator), addr(pub.intake), addr(pub.treasury),
      nativeToScVal([new Address(xlmSac), new Address(usdcSac)]), nativeToScVal(limits.map(i128)), u64(BigInt(window)), u64(BigInt(expiry)),
    ],
  }))))!
  const collector = existing ?? Address.fromScVal(deployed!.value!).toString()
  if (expected && collector !== expected) throw new Error('the contract did not get the expected address')
  if (existing) console.log('found the contract from an earlier run')
  else await step('custodian registered its key', invoke(keys.custodian, collector, 'register_custodian', addr(pub.custodian), addr(pub.voucher)), 'register_custodian')

  const { admin, operator, intake, treasury, exchange, payer, custodian, voucher } = pub
  const out: Deployment = {
    network: 'testnet', rpcUrl: RPC_URL, horizonUrl: HORIZON_URL, collector, wasmHash: wasmHash.toString('hex'), startLedger: deployed?.ledger ?? await createdIn(pub.admin),
    admin, operator, intake, treasury, exchange, payer, custodian, voucher, window, expiry,
    tokens: [
      { code: 'XLM', contract: xlmSac, issuer: null, limit: args['xlm-limit'] },
      { code: 'USDC', contract: usdcSac, issuer: pub.issuer, limit: args['usdc-limit'] },
    ],
    transactions,
  }
  if (existsSync(path)) {
    const kept = join(ROOT, '.rossby', `${args.name}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`)
    mkdirSync(join(ROOT, '.rossby'), { recursive: true })
    copyFileSync(path, kept)
    console.log('previous deployment file kept at', kept)
  }
  writeDeployment(path, out)
  console.log(`\ncollector ${collector}\nsaved     ${path}\nfees      ${xlm(budget.charged)} XLM`)
})
