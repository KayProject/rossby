// The hosted service: the watcher and the API in one process, for a host that may clear its disk at any time.
// Every key comes from ROSSBY_SEED, and the seed also fixes the contract's address, so a restart finds the same contract
// and reads its records back from the network.
import { spawn } from 'node:child_process'
import { createHmac, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage } from 'node:http'
import { registerHooks } from 'node:module'
import path from 'node:path'
import { Asset, Keypair, Operation } from '@stellar/stellar-sdk'
import { ROLES, loadKeys, send, server, type Role } from '../../scripts/stellar.ts'
import { isWebApp } from '../lib/caller.ts'
import { pollMs } from '../lib/env.ts'
import { plain, redact } from '../lib/errors.ts'
import { BROWSER, VISITOR } from '../lib/guard.ts'
import { context } from '../lib/service.ts'

registerHooks({
  resolve: (name, ctx, next) => next(name.startsWith('@/') ? new URL(`../${name.slice(2)}.ts`, import.meta.url).href : name, ctx),
})

const ROOT = path.join(import.meta.dirname, '../..')
const NAME = 'hosted'
const PORT = Number(process.env.PORT || 4330)
const MAX_BODY = 64 * 1024
const DAY = 86_400_000
const COOKIE = 'rossby-browser'
const env = (name: string): string => {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is not set`)
  return value
}
const site = { issuer: env('ROSSBY_SITE_ISSUER'), audience: env('ROSSBY_SITE_AUDIENCE'), project: env('ROSSBY_SITE_PROJECT') }
const seed = env('ROSSBY_SEED')
if (seed.length < 32) throw new Error('ROSSBY_SEED must be at least 32 characters')
process.env.ROSSBY_SHARED = '1'
process.env.ROSSBY_DEMO = '1'
process.env.ROSSBY_DEPLOYMENT = path.join(ROOT, 'deployments', `${NAME}.json`)
env('ROSSBY_ORIGIN')

const log = (...args: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...args)
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const derive = (label: string) => createHmac('sha256', seed).update(`rossby ${label}`).digest()

let ready = false
let lastPass = 0
let problem: string | null = 'starting'

// --- setup

function writeKeys() {
  const keys = Object.fromEntries(ROLES.map((r) => [r, Keypair.fromRawEd25519Seed(derive(`key ${r}`)).secret()]))
  const file = path.join(ROOT, '.demo/keys.json')
  const text = JSON.stringify(keys)
  // Keys made by anything else are never replaced.
  if (existsSync(file) && readFileSync(file, 'utf8') !== text) throw new Error(`${file} holds other keys. Run the hosted service from its own copy.`)
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
  writeFileSync(file, text, { mode: 0o600 })
}

const script = (name: string, ...args: string[]) => new Promise<void>((done, fail) => {
  // Scripts sign with the saved keys and have no use for the seed.
  const { ROSSBY_SEED: _seed, ...rest } = process.env
  const child = spawn(process.execPath, [path.join(ROOT, 'scripts', name), ...args], { cwd: ROOT, env: rest, stdio: 'inherit' })
  child.on('error', fail)
  child.on('exit', (code) => (code === 0 ? done() : fail(new Error(`${name} ended with ${code}`))))
})

// --- API

type Handler = (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>
type Route = Partial<Record<'GET' | 'POST', Handler>>
const PATHS = ['overview', 'deposits', 'deposits/[id]', 'invoices', 'invoices/[id]', 'invoices/[id]/cancel', 'actions', 'demo/pay', 'tx/build', 'tx/submit']
const routes = await Promise.all(PATHS.map(async (p) => ({
  match: new RegExp(`^/api/${p.replace('[id]', '([^/]+)')}$`),
  route: (await import(`../app/api/${p}/route.ts`)) as Route,
})))

async function readBody(req: IncomingMessage): Promise<string | null> {
  const parts: Buffer[] = []
  let size = 0
  for await (const part of req as AsyncIterable<Buffer>) {
    if ((size += part.length) > MAX_BODY) return null
    parts.push(part)
  }
  return Buffer.concat(parts).toString()
}

const say = (status: number, body: unknown) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } })

async function answer(req: IncomingMessage): Promise<Response> {
  const url = new URL(req.url ?? '/', 'http://service')
  const { method = 'GET' } = req
  if (url.pathname === '/healthz' && (method === 'GET' || method === 'HEAD')) {
    // A slow start is not a failure. A watcher that has stopped is.
    const stuck = ready && Date.now() - lastPass > 5 * 60_000
    return say(stuck ? 503 : 200, { ready, problem })
  }
  const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1]
  if (!token || !(await isWebApp(token, site))) return say(403, { error: 'Use the website.' })
  if (!ready) return say(503, { error: 'Rossby is starting up. This can take a minute.' })
  if (method !== 'GET' && method !== 'POST') return say(405, { error: 'There is nothing here.' })
  for (const { match, route } of routes) {
    const found = match.exec(url.pathname)
    const handler = route[method]
    if (!found || !handler) continue
    const body = method === 'POST' ? await readBody(req) : undefined
    if (body === null) return say(413, { error: 'The request is too large.' })
    const known = new RegExp(`(?:^|;\\s*)${COOKIE}=([0-9a-f]{32})(?:;|$)`).exec(req.headers.cookie ?? '')?.[1]
    const browser = known ?? randomBytes(16).toString('hex')
    const headers = new Headers({ [VISITOR]: String(req.headers['x-visitor'] ?? 'unknown').slice(0, 64), [BROWSER]: browser })
    for (const name of ['origin', 'content-type'] as const) if (req.headers[name]) headers.set(name, req.headers[name]!)
    const res = await handler(new Request(url, { method, headers, body }), { params: Promise.resolve({ id: decodeURIComponent(found[1] ?? '') }) })
    if (method === 'POST' && !known) res.headers.append('set-cookie', `${COOKIE}=${browser}; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax`)
    return res
  }
  return say(404, { error: 'There is nothing here.' })
}

createServer(async (req, res) => {
  let out: Response
  try {
    out = await answer(req)
  } catch (e) {
    log('request failed:', redact((e as Error).message).slice(0, 200))
    out = say(500, { error: 'Something went wrong here. Please try again.' })
  }
  res.writeHead(out.status, Object.fromEntries(out.headers))
  res.end(req.method === 'HEAD' ? undefined : await out.text())
}).listen(PORT, () => log('listening on', PORT))

// --- upkeep

const XLM_LOW = 4000
const USDC_LOW = 40_000
const PAYS: Role[] = ['payer', 'exchange', 'custodian']
let topUps = 0
setInterval(() => (topUps = 0), DAY).unref()

// Keeps the demo accounts in test money, from the public faucet and the demo's own test dollar.
async function topUp() {
  const { horizonUrl, tokens } = context().d
  const keys = loadKeys()
  const usdc = new Asset('USDC', tokens.find((t) => t.code === 'USDC')!.issuer!)
  for (const role of ['operator', 'admin', 'intake', ...PAYS] as Role[]) {
    const id = keys[role].publicKey()
    const res = await fetch(`${horizonUrl}/accounts/${id}`, { signal: AbortSignal.timeout(20_000) })
    if (!res.ok) throw new Error(`the ${role} account could not be read (${res.status})`)
    const { balances } = (await res.json()) as { balances: { asset_type: string; asset_code?: string; asset_issuer?: string; balance: string }[] }
    if (Number(balances.find((b) => b.asset_type === 'native')?.balance) < XLM_LOW && topUps < 20) {
      topUps++
      const extra = Keypair.random()
      const gift = await fetch(`https://friendbot.stellar.org/?addr=${extra.publicKey()}`, { signal: AbortSignal.timeout(60_000) })
      if (!gift.ok) throw new Error(`the faucet refused (${gift.status})`)
      await send(extra, Operation.accountMerge({ destination: id }))
      log('added test XLM to the', role)
    }
    if (PAYS.includes(role) && Number(balances.find((b) => b.asset_code === 'USDC' && b.asset_issuer === usdc.getIssuer())?.balance ?? 0) < USDC_LOW) {
      await send(keys.issuer, Operation.payment({ destination: id, asset: usdc, amount: '100000' }))
      log('added test USDC to the', role)
    }
  }
}

async function every(ms: number, first: number, name: string, job: () => Promise<unknown>) {
  await sleep(first)
  for (;;) {
    await job().catch((e: Error) => log(`${name} failed:`, redact(e.message).slice(0, 200)))
    await sleep(ms)
  }
}

async function watch() {
  let wait = pollMs()
  for (;;) {
    try {
      const { busy } = await context().engine.tick()
      lastPass = Date.now()
      problem = null
      // The site opens once every known record has been read back.
      if (!ready) log('ready')
      ready = true
      wait = busy ? 0 : pollMs()
    } catch (e) {
      problem = plain(e)
      wait = Math.min(Math.max(wait, 1000) * 2, 30_000)
      log('pass failed:', problem, redact(String((e as Error).cause ?? (e as Error).message)).slice(0, 200))
    }
    await sleep(wait)
  }
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => process.exit(0))
writeKeys()
for (let wait = 5000; ; wait = Math.min(wait * 2, 60_000)) {
  try {
    await server.getHealth()
    await script('setup.ts', '--name', NAME, '--salt', derive('contract').toString('hex'), '--expiry', '3600', '--force')
    break
  } catch (e) {
    problem = 'setting up'
    log('setup failed, trying again:', redact((e as Error).message).slice(0, 200))
    await sleep(wait)
  }
}
log('watching', context().d.collector)
void every(600_000, 30_000, 'top-up', topUp)
void every(DAY, 300_000, 'renewal', () => script('renew.ts', '--name', NAME, '--days', '40', '--max-xlm', '1000'))
void watch()
