import type { Metadata } from 'next'
import { InvoicesScreen } from '@/components/public/InvoicesScreen'
import { Shell } from '@/components/public/Shell'

export const metadata: Metadata = { title: 'Invoices', robots: { index: false } }

export default function Page() {
  return <Shell><InvoicesScreen /></Shell>
}
