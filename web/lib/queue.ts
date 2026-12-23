import { randomUUID } from 'node:crypto'
import type { Db } from './db.ts'

const HOLD_MS = 20_000
const tails = new Map<string, Promise<unknown>>()
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

// Runs jobs that use the same signing key one after another, in this process and in any other that shares the database.
export function inTurn<T>(db: Db, key: string, job: () => Promise<T>): Promise<T> {
  const run = async () => {
    const holder = randomUUID()
    const name = `key:${key}`
    while (!db.claimLease(name, holder, HOLD_MS)) await sleep(200)
    const renewing = setInterval(() => db.renewLease(name, holder, HOLD_MS), HOLD_MS / 4)
    try {
      return await job()
    } finally {
      clearInterval(renewing)
      db.releaseLease(name, holder)
    }
  }
  const next = (tails.get(key) ?? Promise.resolve()).then(run, run)
  tails.set(key, next)
  return next
}
