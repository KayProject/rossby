'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

export type Poll<T> = { data?: T; error?: string; status?: number; loading: boolean }

// Fetches JSON now and every `ms` after, keeping the last good data through a failed poll.
// Rests while the tab is hidden. `refresh` asks again at once. A null url waits.
// A new url starts empty, unless `keep` says the old answer may stay until the new one is in.
export function usePoll<T>(url: string | null, ms = 3000, keep = false): Poll<T> & { refresh: () => void } {
  const [saved, setState] = useState<Poll<T> & { of: string | null }>({ loading: true, of: url })
  const again = useRef<() => void>(() => {})

  useEffect(() => {
    if (!url) return
    let alive = true
    let run = 0
    let timer: ReturnType<typeof setTimeout>
    if (!keep) setState({ loading: true, of: url })
    const tick = async () => {
      const mine = ++run
      clearTimeout(timer)
      if (!document.hidden) {
        let status: number | undefined
        try {
          const res = await fetch(url, { cache: 'no-store' })
          status = res.status
          const body = await res.json().catch(() => null)
          if (!res.ok || body === null) throw new Error(body?.error ?? 'The server did not answer as expected.')
          if (alive && mine === run) setState({ data: body as T, status, loading: false, of: url })
        } catch (e) {
          const error = e instanceof TypeError ? 'Couldn’t reach the server.' : (e as Error).message
          if (alive && mine === run) setState((s) => ({ data: s.data, error, status, loading: false, of: url }))
        }
      }
      if (alive && mine === run) timer = setTimeout(tick, ms)
    }
    const onShow = () => !document.hidden && tick()
    again.current = tick
    document.addEventListener('visibilitychange', onShow)
    tick()
    return () => {
      alive = false
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onShow)
    }
  }, [url, ms, keep])

  const { of, ...answer } = saved
  const state: Poll<T> = keep || of === url ? answer : { loading: true }
  return { ...state, refresh: useCallback(() => again.current(), []) }
}
