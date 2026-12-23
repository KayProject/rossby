import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

export type DeploymentToken = { code: string; contract: string; issuer: string | null; limit: string }
export type Deployment = {
  network: string
  rpcUrl: string
  horizonUrl: string
  collector: string
  startLedger: number
  admin: string
  operator: string
  intake: string
  treasury: string
  exchange: string
  payer: string
  custodian: string
  voucher: string
  window: number
  expiry: number
  tokens: DeploymentToken[]
}

// The repository root, whether the process starts there or in web/.
export function root(): string {
  if (process.env.ROSSBY_ROOT) return process.env.ROSSBY_ROOT
  const cwd = process.cwd()
  for (const dir of [cwd, path.dirname(cwd)]) if (existsSync(path.join(/* turbopackIgnore: true */ dir, 'deployments'))) return dir
  return cwd
}

export const inRoot = (file: string) => (path.isAbsolute(file) ? file : path.join(/* turbopackIgnore: true */ root(), file))

export const isDemo = () => process.env.ROSSBY_DEMO === '1'
export const isFixtures = () => process.env.ROSSBY_FIXTURES === '1'
export const dbPath = () => inRoot(process.env.ROSSBY_DB || '.demo/rossby.db')
export const pollMs = () => Math.max(1000, Number(process.env.ROSSBY_POLL_MS) || 5000)

const list = (value: string | undefined) => (value ?? '').split(',').map((s) => s.trim()).filter(Boolean)
export const customerIds = () => list(process.env.ROSSBY_CUSTOMERS ?? '1001,1002,1003')
export const custodianAccounts = () => list(process.env.ROSSBY_CUSTODIANS)
export const allowedOrigins = () => ['http://127.0.0.1:4320', 'http://localhost:4320', ...list(process.env.ROSSBY_ORIGIN)]

let loaded: { file: string; at: number; value: Deployment } | undefined

export function deployment(): Deployment {
  const file = inRoot(process.env.ROSSBY_DEPLOYMENT || 'deployments/local.json')
  const at = statSync(/* turbopackIgnore: true */ file).mtimeMs
  if (loaded?.file === file && loaded.at === at) return loaded.value
  const value = JSON.parse(readFileSync(/* turbopackIgnore: true */ file, 'utf8')) as Deployment
  if (value.network !== 'testnet') throw new Error('only testnet deployments are supported')
  if (!value.window || !value.expiry || !value.tokens?.every((t) => t.limit)) throw new Error('the deployment file is out of date')
  loaded = { file, at, value }
  return value
}
