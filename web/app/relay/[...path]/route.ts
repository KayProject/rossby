import { json } from '@/lib/http'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

const PASSED = ['content-type', 'origin', 'cookie']

// Hands an API request to the hosted service, so browsers only ever talk to this site.
async function relay(req: Request, ctx: { params: Promise<{ path: string[] }> }): Promise<Response> {
  const service = process.env.ROSSBY_SERVICE_URL
  if (!service) return json({ error: 'There is nothing here.' }, 404)
  const { path } = await ctx.params
  const headers = new Headers()
  for (const name of PASSED) if (req.headers.has(name)) headers.set(name, req.headers.get(name)!)
  headers.set('authorization', `Bearer ${req.headers.get('x-vercel-oidc-token') ?? ''}`)
  headers.set('x-visitor', req.headers.get('x-real-ip') ?? 'unknown')
  try {
    const res = await fetch(`${service}/api/${path.map(encodeURIComponent).join('/')}${new URL(req.url).search}`, {
      method: req.method, headers, body: req.method === 'POST' ? await req.text() : undefined, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(110_000),
    })
    const out = new Headers({ 'content-type': 'application/json', 'cache-control': 'no-store' })
    const cookie = res.headers.get('set-cookie')
    if (cookie) out.set('set-cookie', cookie)
    // The host answers with its own page while the service restarts.
    if (!/json/.test(res.headers.get('content-type') ?? '')) return json({ error: 'Rossby is starting up. This can take a minute.' }, 503)
    return new Response(await res.text(), { status: res.status, headers: out })
  } catch (e) {
    console.error('relay failed:', (e as Error).message)
    return json({ error: 'Rossby’s server didn’t answer in time. Check the list before trying again.' }, 503)
  }
}

export { relay as GET, relay as POST }
