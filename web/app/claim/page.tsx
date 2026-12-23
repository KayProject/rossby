import type { Metadata } from 'next'
import { ClaimStart } from '@/components/public/ClaimStart'
import { Shell } from '@/components/public/Shell'

export const metadata: Metadata = {
  title: 'Find a missing payment',
  description: 'Paste a transaction hash to see where your payment is, then get it back or have it counted.',
  alternates: { canonical: '/claim' },
}

export default function Page() {
  return <Shell><ClaimStart /></Shell>
}
