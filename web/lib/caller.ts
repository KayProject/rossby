import { createPublicKey, verify, type JsonWebKey } from 'node:crypto'

// Vercel signs a token for each server request the web app makes. The service answers only requests that carry one.
type Key = JsonWebKey & { kid: string }
export type Site = { issuer: string; audience: string; project: string }
const KEYS_FOR_MS = 3_600_000
const REFETCH_AFTER_MS = 60_000
let known: { at: number; keys: Key[] } = { at: 0, keys: [] }

async function fetchKeys(issuer: string): Promise<Key[]> {
  const res = await fetch(`${issuer}/.well-known/jwks`, { signal: AbortSignal.timeout(5000) })
  if (!res.ok) throw new Error(`Signing keys: ${res.status}`)
  return ((await res.json()) as { keys: Key[] }).keys
}

async function keyFor(kid: string, load: () => Promise<Key[]>): Promise<Key | undefined> {
  const age = Date.now() - known.at
  const found = known.keys.find((k) => k.kid === kid)
  if ((found && age < KEYS_FOR_MS) || age < REFETCH_AFTER_MS) return found
  known = { at: Date.now(), keys: await load() }
  return known.keys.find((k) => k.kid === kid)
}

/** Whether `token` was signed by Vercel for the live web app. */
export async function isWebApp(token: string, site: Site, load = () => fetchKeys(site.issuer), now = Date.now() / 1000): Promise<boolean> {
  try {
    const [head, body, signature] = token.split('.')
    const read = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString())
    const { alg, kid } = read(head)
    if (alg !== 'RS256') return false
    const jwk = await keyFor(kid, load)
    if (!jwk || !verify('RSA-SHA256', Buffer.from(`${head}.${body}`), createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(signature, 'base64url'))) return false
    const c = read(body)
    return c.iss === site.issuer && c.aud === site.audience && c.project_id === site.project && c.environment === 'production' && c.exp > now
  } catch {
    return false
  }
}
