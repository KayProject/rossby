import { useMemo } from 'react'
import { qr } from './qr'
import s from './public.module.css'

// Dark on white in both themes, with the quiet border scanners need.
export function QrCode({ text, label }: { text: string; label: string }) {
  const path = useMemo(() => qr(text)?.map((row, y) => row.map((dark, x) => (dark ? `M${x + 4} ${y + 4}h1v1h-1z` : '')).join('')).join(''), [text])
  if (!path) return null
  return (
    <svg className={s.qr} viewBox="0 0 41 41" role="img" aria-label={label} shapeRendering="crispEdges">
      <rect width="41" height="41" fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  )
}
