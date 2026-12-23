// Records, credits, refunds and sweeps payments until stopped. `--once` runs until there is nothing left to do.
import { pollMs } from '../lib/env.ts'
import { plain, redact } from '../lib/errors.ts'
import { context } from '../lib/service.ts'

const MAX_BACKOFF_MS = 30_000
const once = process.argv.includes('--once')
const log = (...args: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...args)

let stopping = false
let wake = () => {}
for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    stopping = true
    wake()
  })
}
const sleep = (ms: number) => new Promise<void>((r) => {
  const t = setTimeout(r, ms)
  wake = () => (clearTimeout(t), r())
})

const report = () => {
  const { db } = context()
  for (const b of db.get<any[]>('balances') ?? []) log(b.token, 'balance', b.balance, 'held', b.held, 'waiting', b.waiting, b.ok ? 'ok' : b.problem)
}

log('watching', context().d.collector)
let backoff = pollMs()
let failures = 0
while (!stopping) {
  let wait = pollMs()
  try {
    const { ran, busy } = await context().engine.tick()
    if (!ran) log('another watcher is running')
    failures = 0
    backoff = wait
    if (busy) wait = 0
    else if (once && ran) {
      report()
      break
    }
  } catch (e) {
    backoff = Math.min(backoff * 2, MAX_BACKOFF_MS)
    wait = backoff
    log('pass failed:', plain(e), redact(String((e as Error).cause ?? (e as Error).message)).slice(0, 200))
    if (once && ++failures >= 3) {
      process.exitCode = 1
      break
    }
  }
  if (wait && !stopping) await sleep(wait)
}
context().db.close()
log('stopped')
