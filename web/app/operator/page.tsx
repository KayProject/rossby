import type { Metadata } from 'next'
import { AppHeader } from '@/components/app/AppHeader'
import { OperatorScreen } from '@/components/app/OperatorScreen'
import { Footer } from '@/components/site/Footer'

export const metadata: Metadata = { title: 'Operator', robots: { index: false } }

export default function Page() {
  return (
    <>
      <AppHeader />
      <OperatorScreen />
      <Footer />
    </>
  )
}
