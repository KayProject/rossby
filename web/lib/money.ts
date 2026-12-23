// Amounts are decimal strings of whole units outside and bigint units of 1e-7 inside.
const SCALE = 10_000_000n
const MAX = (1n << 63n) - 1n

export function toUnits(text: string): bigint {
  const m = /^(\d{1,12})(?:\.(\d{1,7}))?$/.exec(text)
  if (!m) throw new Error('not an amount')
  const units = BigInt(m[1]) * SCALE + BigInt((m[2] ?? '').padEnd(7, '0'))
  if (units > MAX) throw new Error('amount is too large')
  return units
}

export function fromUnits(units: bigint): string {
  const abs = units < 0n ? -units : units
  const frac = (abs % SCALE).toString().padStart(7, '0').replace(/0+$/, '')
  return `${units < 0n ? '-' : ''}${abs / SCALE}${frac ? `.${frac}` : ''}`
}
