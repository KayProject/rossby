import { ApiError } from './errors.ts'

// Rules for a site many people share: what the operator's keys do for a visitor, and how much one visitor may do in an hour.
// They hold unless ROSSBY_PRIVATE=1 says that everyone who can open this copy may act as the operator.
export const isShared = () => process.env.ROSSBY_PRIVATE !== '1'

/** Set by the hosted service itself, never taken from outside. */
export const VISITOR = 'x-rossby-visitor'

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
  invoice: [new Limit(10), new Limit(100)],
  act: [new Limit(60), new Limit(600)],
  wallet: [new Limit(120), new Limit(1200)],
} as const

export function spend(kind: keyof typeof limits, req: Request): void {
  if (!isShared()) return
  const who = req.headers.get(VISITOR) ?? 'unknown'
  const [each, all] = limits[kind]
  if (!each.has(who)) throw new ApiError(429, 'You’ve reached the hourly limit. Try again later.')
  if (!all.has('all')) throw new ApiError(429, 'Rossby is busy right now. Try again later.')
  each.add(who)
  all.add('all')
}
