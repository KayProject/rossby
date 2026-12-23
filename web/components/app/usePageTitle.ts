'use client'

import { useEffect } from 'react'

/** Names the browser tab after what the page shows once it has loaded. Null keeps the page's own title. */
export function usePageTitle(title: string | null) {
  useEffect(() => {
    if (title) document.title = `${title} | Rossby`
  }, [title])
}
