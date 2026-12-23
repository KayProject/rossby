import { formatAmount, toUnits } from '@/components/app/format'

/** Smallest units back to a decimal string. */
export function decimal(value: bigint): string {
  const part = (value % 10_000_000n).toString().padStart(7, '0').replace(/0+$/, '')
  return `${value / 10_000_000n}${part ? `.${part}` : ''}`
}

export const money = (amount: string, token: string) => `${formatAmount(amount)} ${token}`

/** What is wrong with a typed amount, or null when it can be used. */
export function amountProblem(text: string): string | null {
  if (!text) return 'Enter an amount.'
  if (!/^\d{1,11}(\.\d+)?$/.test(text)) return 'Use digits only, for example 25 or 25.50.'
  if (!/^\d+(\.\d{1,7})?$/.test(text)) return 'Use 7 decimal places or fewer.'
  return toUnits(text) > 0n ? null : 'Enter an amount above zero.'
}
