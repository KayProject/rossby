import type { Metadata } from 'next'
import { LegalPage } from '@/components/legal/LegalPage'

export const metadata: Metadata = {
  title: 'Terms',
  description: 'Terms for Rossby are coming soon.',
  alternates: { canonical: '/legal/terms' },
  robots: { index: false },
}

export default function Terms() {
  return <LegalPage title="Terms" soon />
}
