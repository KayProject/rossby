import type { Metadata } from 'next'
import { PayScreen } from '@/components/public/PayScreen'
import { Shell } from '@/components/public/Shell'

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  return { title: `Pay invoice ${decodeURIComponent((await params).id)}`, robots: { index: false } }
}

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <Shell simple><PayScreen id={decodeURIComponent((await params).id)} /></Shell>
}
