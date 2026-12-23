import type { Metadata } from 'next'
import { ClaimScreen } from '@/components/public/ClaimScreen'
import { Shell } from '@/components/public/Shell'

export const metadata: Metadata = { title: 'Your payment', robots: { index: false } }

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <Shell><ClaimScreen id={decodeURIComponent((await params).id)} /></Shell>
}
