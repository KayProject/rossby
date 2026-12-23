import type { Metadata } from 'next'
import { CustodianScreen } from '@/components/public/CustodianScreen'
import { Shell } from '@/components/public/Shell'

export const metadata: Metadata = {
  title: 'For exchanges',
  description: 'Exchanges confirm which customer made a payment, and the refund goes straight to that customer.',
  alternates: { canonical: '/custodian' },
}

export default async function Page({ searchParams }: { searchParams: Promise<{ payment?: string | string[] }> }) {
  const { payment } = await searchParams
  return <Shell><CustodianScreen payment={typeof payment === 'string' ? payment : undefined} /></Shell>
}
