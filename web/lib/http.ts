import { allowedOrigins } from './env.ts'
import { ApiError, ChainError, ContractError, plain, redact } from './errors.ts'
import type { Action, ActionRequest } from './types.ts'

const MAX_BODY = 64 * 1024
export const ACTIONS: Action[] = ['claim', 'credit', 'register_custodian', 'vouch', 'challenge', 'approve', 'settle', 'expire']

export const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'cache-control': 'no-store' } })

export async function answer(run: () => unknown): Promise<Response> {
  try {
    return json(await run())
  } catch (e) {
    if (e instanceof ApiError) return json({ error: plain(e) }, e.status)
    if (e instanceof ContractError) return json({ error: plain(e) }, 409)
    console.error('request failed:', redact(e instanceof Error ? e.message : JSON.stringify(e) ?? 'unknown').slice(0, 300))
    if (e instanceof ChainError) return json({ error: plain(e) }, 502)
    return json({ error: 'Something went wrong here. Please try again.' }, 500)
  }
}

export function checkOrigin(req: Request): void {
  if (!allowedOrigins().includes(req.headers.get('origin') ?? '')) throw new ApiError(403, 'This request came from another site.')
}

export async function body(req: Request): Promise<Record<string, unknown>> {
  if (!/^application\/json\b/i.test(req.headers.get('content-type') ?? '')) throw new ApiError(415, 'Send the request as JSON.')
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) throw new ApiError(413, 'The request is too large.')
  const text = await req.text()
  if (text.length > MAX_BODY) throw new ApiError(413, 'The request is too large.')
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw new ApiError(400, 'The request is not valid JSON.')
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ApiError(400, 'The request must be a JSON object.')
  return value as Record<string, unknown>
}

export function hex64(value: unknown, what: string): string {
  if (typeof value !== 'string' || !/^[0-9a-f]{64}$/i.test(value)) throw new ApiError(400, `${what} must be 64 letters and digits, 0-9 and a-f.`)
  return value.toLowerCase()
}

export function numericId(value: unknown, what: string): string {
  if (typeof value !== 'string' || !/^[1-9]\d{0,19}$/.test(value) || BigInt(value) >= 1n << 64n) throw new ApiError(400, `${what} must be a whole number above zero, sent as text.`)
  return value
}

export function invoiceId(value: unknown): string {
  const id = numericId(value, 'The invoice number')
  if (BigInt(id) < 1_000_000_000n) throw new ApiError(400, 'Invoice numbers start at 1000000000.')
  return id
}

export function amount(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{1,11}(\.\d{1,7})?$/.test(value) || !/[1-9]/.test(value)) {
    throw new ApiError(400, 'The amount must be a number above zero with at most 7 decimals, sent as text.')
  }
  return value
}

/** The account a request asks about, or null when it names none. */
export function accountIn(req: Request, name: string): string | null {
  const value = new URL(req.url).searchParams.get(name)
  if (value !== null && !/^[GC][A-Z2-7]{55}$/.test(value)) throw new ApiError(400, `The ${name} must be a Stellar address.`)
  return value
}

export function text(value: unknown, what: string, max: number): string {
  if (typeof value !== 'string' || value.length > max) throw new ApiError(400, `${what} must be text of at most ${max} characters.`)
  return value.trim()
}

export function oneOf<T extends string>(value: unknown, options: readonly T[], what: string): T {
  if (!options.includes(value as T)) throw new ApiError(400, `${what} must be one of: ${options.join(', ')}.`)
  return value as T
}

export function actionRequest(b: Record<string, unknown>): ActionRequest {
  const action = oneOf(b.action, ACTIONS, 'The action')
  const out: ActionRequest = { action }
  if (action === 'register_custodian') {
    if (b.voucher !== undefined) out.voucher = text(b.voucher, 'The voucher key', 56)
    return out
  }
  out.deposit = hex64(b.deposit, 'The deposit number')
  if (action === 'credit' || action === 'vouch') out.customerId = numericId(b.customerId, 'The memo')
  return out
}
