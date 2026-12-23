'use client'

import { useEffect, useRef, useState } from 'react'

type Line = { key: number; text: string; urgent: boolean }

const EVENT = 'rossby:announce'

/** Says one line to a screen reader. `urgent` interrupts, for errors. */
export function announce(text: string, urgent = false) {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { text, urgent } }))
}

/** Says `text` when it changes. An empty text says nothing. */
export function useSay(text: string) {
  useEffect(() => {
    if (text) announce(text)
  }, [text])
}

export type News = { id: string; name: string; word: string }

/** Says which items changed since the last poll. An item with an empty word stays quiet. */
export function useNews(items: News[] | undefined, sayNew = true) {
  const seen = useRef<Map<string, string> | null>(null)
  useEffect(() => {
    if (!items) return
    const before = seen.current
    seen.current = new Map(items.map((i) => [i.id, i.word]))
    if (!before) return
    const changed = items.filter((i) => i.word && before.get(i.id) !== i.word && (sayNew || before.has(i.id)))
    if (changed.length > 3) announce(`${changed.length} items changed.`)
    else if (changed.length) announce(changed.map((i) => `${i.name}: ${i.word}.`).join(' '))
  }, [items, sayNew])
}

// The page's two live regions. Lines are added, then cleared so nobody reads old news at the end of the page.
export function Announcer() {
  const [lines, setLines] = useState<Line[]>([])
  useEffect(() => {
    let key = 0
    const timers = new Set<ReturnType<typeof setTimeout>>()
    let last = { text: '', at: 0 }
    const hear = (e: Event) => {
      const said = (e as CustomEvent<{ text: string; urgent: boolean }>).detail
      // The same line twice in a second is one piece of news.
      if (said.text === last.text && Date.now() - last.at < 1000) return
      last = { text: said.text, at: Date.now() }
      const line: Line = { key: ++key, ...said }
      setLines((l) => [...l, line])
      const timer = setTimeout(() => {
        timers.delete(timer)
        setLines((l) => l.filter((x) => x.key !== line.key))
      }, 7000)
      timers.add(timer)
    }
    window.addEventListener(EVENT, hear)
    return () => {
      window.removeEventListener(EVENT, hear)
      timers.forEach(clearTimeout)
    }
  }, [])
  const list = (urgent: boolean) => lines.filter((l) => l.urgent === urgent).map((l) => <p key={l.key}>{l.text}</p>)
  return (
    <>
      <div className="visually-hidden" aria-live="polite">{list(false)}</div>
      <div className="visually-hidden" aria-live="assertive">{list(true)}</div>
    </>
  )
}
