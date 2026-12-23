import type { Metadata } from 'next'
import { Nav } from '@/components/site/Nav'
import { Footer, legalLinks } from '@/components/site/Footer'
import { Hero } from '@/components/landing/Hero'
import { Choice, Closing, Exchanges, Invoices, Lookup, Statement } from '@/components/landing/Sections'

export const metadata: Metadata = { alternates: { canonical: '/' } }

const links = [
  { href: '#how', label: 'How it works' },
  { href: '#invoices', label: 'Invoices' },
  { href: '#exchanges', label: 'Exchanges' },
]

export default function Home() {
  return (
    <>
      <span id="top" />
      <Nav overDark links={links} action={{ href: '/operator', label: 'Open the demo' }} />
      <main id="main-content">
        <Hero />
        <Statement />
        <Choice />
        <Lookup />
        <Invoices />
        <Exchanges />
        <Closing />
      </main>
      <Footer legal={legalLinks} />
    </>
  )
}
