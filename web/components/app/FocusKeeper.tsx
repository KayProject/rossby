'use client'

import { useEffect } from 'react'

// Finds where focus goes inside a `data-focus-home` element: its first link, its title, or the element itself.
function landing(home: HTMLElement): HTMLElement {
  const inside = { link: 'a[href]', title: 'h1, h2' }[home.dataset.focusHome ?? '']
  return (inside && home.querySelector<HTMLElement>(inside)) || home
}

// Keeps keyboard focus on the page when the focused control goes away after an action, a refresh or a move to
// another screen. It lands on the nearest `data-focus-home` still there, or on the page title.
export function FocusKeeper() {
  useEffect(() => {
    let last: Element | null = null
    let around: HTMLElement[] = []
    const remember = (e: FocusEvent) => {
      last = e.target as Element
      around = []
      for (let el = last.parentElement; el; el = el.parentElement) if (el.dataset.focusHome !== undefined) around.push(el)
    }
    // A press on an empty part of the page drops focus on purpose.
    const forget = () => (last = null)
    const keep = () => {
      if (!last || last.isConnected || document.activeElement !== document.body) return
      const home = around.find((el) => el.isConnected)
      const target = home ? landing(home) : document.querySelector<HTMLElement>('main h1')
      if (!target) return
      if (target.tabIndex < 0 && !target.hasAttribute('tabindex')) {
        target.setAttribute('tabindex', '-1')
        target.addEventListener('blur', () => target.removeAttribute('tabindex'), { once: true })
      }
      target.focus({ preventScroll: !home })
    }
    const changes = new MutationObserver(keep)
    changes.observe(document.body, { childList: true, subtree: true })
    document.addEventListener('focusin', remember)
    document.addEventListener('pointerdown', forget, true)
    return () => {
      changes.disconnect()
      document.removeEventListener('focusin', remember)
      document.removeEventListener('pointerdown', forget, true)
    }
  }, [])
  return null
}
