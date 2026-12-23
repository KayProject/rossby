import type { Metadata } from 'next'
import { AppHeader } from '@/components/app/AppHeader'
import { DepositScreen } from '@/components/app/DepositScreen'
import { shortId } from '@/components/app/format'
import { Footer } from '@/components/site/Footer'

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  return { title: `Payment ${shortId(decodeURIComponent((await params).id))}`, robots: { index: false } }
}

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
