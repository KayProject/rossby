import type { Metadata } from 'next'
import { AppHeader } from '@/components/app/AppHeader'
import { DepositScreen } from '@/components/app/DepositScreen'
import { Footer } from '@/components/site/Footer'

export const metadata: Metadata = { title: 'Payment', robots: { index: false } }

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return (
    <>
      <AppHeader />
      <DepositScreen id={decodeURIComponent(id)} />
      <Footer />
    </>
  )
}
