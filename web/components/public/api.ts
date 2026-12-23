// Calls our own API and turns failures into sentences a person can act on.
export async function call<T>(url: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(url, body === undefined
      ? { cache: 'no-store' }
      : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  } catch {
    throw new Error('Couldn’t reach the server. Check your connection and try again.')
  }
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new Error(data?.error ?? 'The server couldn’t answer. Try again in a moment.')
  return data as T
}

export const message = (e: unknown) => (e instanceof Error ? e.message : 'That didn’t work. Try again.')

/** The 64-character hash inside a pasted hash or explorer link. */
export function findHash(text: string): string | null {
  return text.match(/(?<![0-9a-f])[0-9a-f]{64}(?![0-9a-f])/i)?.[0].toLowerCase() ?? null
}
