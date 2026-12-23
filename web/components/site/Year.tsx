'use client'

import { useEffect, useState } from 'react'

// The current year, corrected in the browser when the page was rendered in an earlier one.
export function Year() {
  const [year, setYear] = useState(() => new Date().getFullYear())
  useEffect(() => setYear(new Date().getFullYear()), [])
  return <span suppressHydrationWarning>{year}</span>
}
