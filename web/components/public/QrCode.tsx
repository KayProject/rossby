import { useMemo } from 'react'
import { qr } from './qr'
import s from './public.module.css'

// Dark on white in both themes, with the quiet border scanners need.
export function QrCode({ text, label }: { text: string; label: string }) {
  const code = useMemo(() => {
    const grid = qr(text)
    return grid && { size: grid.length + 8, path: grid.map((row, y) => row.map((dark, x) => (dark ? `M${x + 4} ${y + 4}h1v1h-1z` : '')).join('')).join('') }
  }, [text])
  if (!code) return null
  return (
    <svg className={s.qr} viewBox={`0 0 ${code.size} ${code.size}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect width={code.size} height={code.size} fill="#fff" />
      <path d={code.path} fill="#000" />
    </svg>
  )
}
