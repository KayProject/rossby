import type { ReactNode } from 'react'
import { AppHeader } from '@/components/app/AppHeader'
import { Footer } from '@/components/site/Footer'

export function Shell({ simple, children }: { simple?: boolean; children: ReactNode }) {
  return (
    <>
      <AppHeader simple={simple} />
      {children}
      <Footer />
    </>
  )
}
