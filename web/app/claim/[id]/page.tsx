import type { Metadata } from 'next'
import { shortId } from '@/components/app/format'
import { ClaimScreen } from '@/components/public/ClaimScreen'
import { Shell } from '@/components/public/Shell'

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  return { title: `Your payment ${shortId(decodeURIComponent((await params).id))}`, robots: { index: false } }
}

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <Shell><ClaimScreen id={decodeURIComponent((await params).id)} /></Shell>
}
