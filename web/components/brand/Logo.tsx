import styles from './Logo.module.css'

type Props = {
  /** Mark and name, or the mark alone. */
  variant?: 'logo' | 'icon'
  /** Which background it sits on. "auto" follows the theme. */
  on?: 'auto' | 'light' | 'dark'
  /** Type size in px. */
  height?: number
  className?: string
}

// One wave carrying one dot, the same drawing as public/icon.svg, cropped to the wave.
export function Logo({ variant = 'logo', on = 'auto', height = 26, className }: Props) {
  return (
    <span className={[styles.logo, styles[on], className].filter(Boolean).join(' ')} style={{ fontSize: height }}>
      <svg viewBox="4 10 56 48" fill="none" stroke="currentColor" strokeWidth="6.5" strokeLinecap="round" aria-hidden="true">
        <path d="M8 34C16 14 24 14 32 34S48 54 56 34" />
        <circle cx="44" cy="29" r="6" fill="currentColor" stroke="none" />
      </svg>
      {variant === 'logo' ? <span>Rossby</span> : <span className="visually-hidden">Rossby</span>}
    </span>
  )
}
