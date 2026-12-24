import { ApiError } from './errors.ts'

// Rules for a site many people share: how much one visitor may do in an hour, and whose payment is whose.
// Outside that setting (ROSSBY_SHARED=1) nothing here applies.
export const isShared = () => process.env.ROSSBY_SHARED === '1'

/** Set by the hosted service itself, never taken from outside. */
export const VISITOR = 'x-rossby-visitor'
export const BROWSER = 'x-rossby-browser'

const HOUR = 3_600_000
const KEEP = 5000

export class Limit {
  private readonly times = new Map<string, number[]>()
  private readonly max: number

  constructor(max: number) {
    this.max = max
  }
  /** Whether `who` still has room, without using any. */
  has(who: string, now = Date.now()): boolean {
    const recent = (this.times.get(who) ?? []).filter((t) => t > now - HOUR)
    if (recent.length) this.times.set(who, recent)
    else this.times.delete(who)
    return recent.length < this.max
  }
  add(who: string, now = Date.now()): void {
    this.times.set(who, [...(this.times.get(who) ?? []), now])
    if (this.times.size > KEEP) this.times.delete(this.times.keys().next().value!)
  }
}

// Per visitor, then for everyone together.
const limits = {
  pay: [new Limit(20), new Limit(200)],
  invoice: [new Limit(10), new Limit(100)],
  act: [new Limit(60), new Limit(600)],
  wallet: [new Limit(120), new Limit(1200)],
} as const

export function spend(kind: keyof typeof limits, req: Request): void {
  if (!isShared()) return
  const who = req.headers.get(VISITOR) ?? 'unknown'
  const [each, all] = limits[kind]
  if (!each.has(who)) throw new ApiError(429, 'You’ve reached this demo’s hourly limit. Try again a little later.')
  if (!all.has('all')) throw new ApiError(429, 'This demo is very busy right now. Try again a little later.')
  each.add(who)
  all.add('all')
}

// Which browser started a payment (by its transaction) or an invoice (by its number). Forgotten on a restart.
const owners = new Map<string, string>()

export function own(key: string, req: Request): void {
  const browser = req.headers.get(BROWSER)
  if (!isShared() || !browser || owners.has(key)) return
  owners.set(key, browser)
  if (owners.size > KEEP) owners.delete(owners.keys().next().value!)
}

/** `unknown` is the answer for something with no known owner. */
export function mayUse(key: string, req: Request, unknown: boolean): boolean {
  if (!isShared()) return true
  const owner = owners.get(key)
  return owner === undefined ? unknown : owner === req.headers.get(BROWSER)
}
