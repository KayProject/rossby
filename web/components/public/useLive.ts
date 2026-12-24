'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

export type Live<T> = { data?: T; error?: string; missing: boolean; loading: boolean; refresh: () => void }

// Reads JSON now and every `ms` after. Keeps the last good answer through a failed read, and tells a 404 apart.
export function useLive<T>(url: string | null, ms = 3000): Live<T> {
  const [saved, setState] = useState<Omit<Live<T>, 'refresh'> & { of: string | null }>({ loading: true, missing: false, of: url })
  const now = useRef(() => {})

  useEffect(() => {
    if (!url) return
    let alive = true
    let timer: ReturnType<typeof setTimeout>
    let turn = 0
    setState({ loading: true, missing: false, of: url })
    const read = async () => {
      const mine = ++turn
      clearTimeout(timer)
      try {
        const res = await fetch(url, { cache: 'no-store' })
        const body = await res.json().catch(() => null)
        if (!alive || mine !== turn) return
        if (res.ok && body) setState({ data: body, loading: false, missing: false, of: url })
        else if (res.status === 404) setState({ loading: false, missing: true, of: url })
        else setState((s) => ({ ...s, loading: false, error: body?.error ?? 'The server couldn’t answer.' }))
      } catch {
        if (alive && mine === turn) setState((s) => ({ ...s, loading: false, error: 'Couldn’t reach the server.' }))
      }
      if (alive && mine === turn) timer = setTimeout(read, ms)
    }
    now.current = read
    read()
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [url, ms])

  // Nothing read for another url may stay on screen.
  const { of, ...answer } = saved
  const state = of === url ? answer : { loading: true, missing: false }
  return { ...state, refresh: useCallback(() => now.current(), []) }
}

/** The current time, ticking each second while `on`. Null until the page is live in the browser. */
export function useNow(on: boolean): number | null {
  const [now, setNow] = useState<number | null>(null)
  useEffect(() => {
    if (!on) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [on])
  return now
}
