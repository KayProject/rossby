// One command for a fresh clone: sets up a testnet deployment if there is none, then runs the watcher and the web app.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { existsSync, readFileSync, renameSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { parseArgs } from 'node:util'

const ROOT = join(import.meta.dirname, '..')
const WEB = join(ROOT, 'web')
const HOST = '127.0.0.1'
const fail = (message: string): never => {
  console.error(`\n${message}`)
  process.exit(1)
}

if (Number(process.versions.node.split('.')[0]) < 24) fail(`This needs Node 24 or newer. You have ${process.versions.node}.`)
const options = {
  options: {
    // Reusing the saved deployment is the default; --resume says so explicitly and fails if there is none.
    resume: { type: 'boolean', default: false },
    fresh: { type: 'boolean', default: false },
    name: { type: 'string', default: 'local' },
    port: { type: 'string', default: '4320' },
  },
} as const
const args = (() => {
  try {
    return parseArgs(options).values
  } catch (e) {
    return fail(`${(e as Error).message}\nUsage: npm run local -- [--port 4350] [--fresh | --resume] [--name local]`)
  }
})()
if (args.resume && args.fresh) fail('Choose --resume or --fresh, not both.')
if (!/^[a-z0-9][a-z0-9-]*$/.test(args.name)) fail('A deployment name uses small letters, digits and dashes.')
const PORT = Number(args.port)
if (!Number.isInteger(PORT) || PORT < 1024 || PORT > 65535) fail('--port must be a number from 1024 to 65535.')
const URL_ = `http://${HOST}:${PORT}`

const run = (command: string, params: string[]) => {
  if (spawnSync(command, params, { cwd: ROOT, stdio: 'inherit' }).status !== 0) fail(`${command} ${params.join(' ')} did not finish. Fix the problem above and run npm run local again.`)
}
if (!existsSync(join(ROOT, 'node_modules/@stellar/stellar-sdk')) || !existsSync(join(ROOT, 'node_modules/next'))) {
  console.log('Installing packages')
  run('npm', ['ci'])
}

await new Promise<void>((resolve) => {
  const probe = createServer().once('error', () => fail(`${URL_} is already in use. Stop the other server, or choose another with --port.`))
  probe.listen(PORT, HOST, () => probe.close(() => resolve()))
})

const path = join(ROOT, 'deployments', `${args.name}.json`)
const database = process.env.ROSSBY_DB ?? join(ROOT, '.rossby/rossby.db')
if (args.resume && !existsSync(path)) fail(`There is no deployment at ${path} to resume.`)
if (args.fresh || !existsSync(path)) {
  console.log('Creating a testnet deployment. This takes about a minute and uses free test money.')
  run(process.execPath, [join(ROOT, 'scripts/setup.ts'), '--name', args.name, '--force'])
  // The saved position and records belong to the previous contract.
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  for (const suffix of ['', '-wal', '-shm']) if (existsSync(database + suffix)) renameSync(database + suffix, `${database}.${stamp}${suffix}`)
} else {
  const d = JSON.parse(readFileSync(path, 'utf8'))
  const fresh = 'Run npm run local -- --fresh for a new one.'
  if (!d.window || !d.payer) fail(`${path} was made for an older contract. ${fresh}`)
  const { deployedAlready, loadKeys } = await import('./stellar.ts')
  if (loadKeys().operator.publicKey() !== d.operator) fail(`The keys on this computer do not belong to ${path}. ${fresh}`)
  if (!(await deployedAlready(d.collector).catch((e: Error) => fail(`Testnet could not be reached: ${e.message}`)))) fail(`The network no longer holds this contract. ${fresh}`)
  console.log(`Using the saved deployment ${d.collector}`)
}

const { custodian } = JSON.parse(readFileSync(path, 'utf8')) as { custodian: string }
const env = {
  ...process.env, ROSSBY_PRIVATE: '1', ROSSBY_CUSTODIANS: process.env.ROSSBY_CUSTODIANS ?? custodian, ROSSBY_ORIGIN: [URL_, process.env.ROSSBY_ORIGIN].filter(Boolean).join(','), ROSSBY_DEPLOYMENT: path, ROSSBY_DB: database,
  NEXT_TELEMETRY_DISABLED: '1',
}
const children: ChildProcess[] = []
let stopping = false

const alive = (c: ChildProcess) => c.exitCode === null && c.signalCode === null
// Each child leads its own process group, so helpers it started stop with it.
const signal = (c: ChildProcess, name: NodeJS.Signals) => {
  try {
    process.kill(-c.pid!, name)
  } catch {}
}
async function stop(code: number) {
  if (stopping) return
  stopping = true
  console.log('\nStopping')
  children.forEach((c) => signal(c, 'SIGTERM'))
  for (let i = 0; i < 40 && children.some(alive); i++) await new Promise((r) => setTimeout(r, 200))
  children.forEach((c) => signal(c, 'SIGKILL'))
  process.exit(code)
}
for (const name of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(name, () => void stop(0))

function start(label: string, params: string[]) {
  const child = spawn(process.execPath, params, { cwd: WEB, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true })
  const show = (chunk: Buffer) => chunk.toString().split('\n').filter((l) => l.trim()).forEach((l) => console.log(`[${label}] ${l}`))
  child.stdout.on('data', show)
  child.stderr.on('data', show)
  child.on('error', (e) => console.error(`[${label}] ${e.message}`))
  child.on('exit', (code) => {
    if (stopping) return
    console.error(`The ${label} stopped by itself (${code ?? 'signal'}).`)
    void stop(1)
  })
  children.push(child)
}
start('watcher', ['worker/watcher.ts'])
start('web', [join(ROOT, 'node_modules/next/dist/bin/next'), 'dev', '-H', HOST, '-p', String(PORT)])

for (let i = 0; !stopping; i++) {
  const ready = await fetch(URL_, { signal: AbortSignal.timeout(30_000) }).then((r) => r.status < 500, () => false)
  if (ready) {
    console.log(`\nRossby is running at ${URL_}\nOperator screen: ${URL_}/operator\nPress Ctrl+C to stop.\n`)
    break
  }
  if (i === 60) {
    console.error('The web app did not answer in time.')
    await stop(1)
  }
  await new Promise((r) => setTimeout(r, 1000))
}
