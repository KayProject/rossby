import type { Metadata } from 'next'
import { Hero } from '@/components/landing/Hero'
import { LandingFooter } from '@/components/landing/LandingFooter'
import { LandingNav } from '@/components/landing/LandingNav'
import { ProductPreview } from '@/components/landing/ProductPreview'
import { Audience, Cards, Claiming, Closing, Invoices, Problems, Proof, Questions, Reasons, Records, Statement } from '@/components/landing/Sections'

export const metadata: Metadata = { alternates: { canonical: '/' } }

export default function Home() {
  return (
    <>
      <span id="top" />
      <LandingNav />
      <main id="main-content" data-landing>
        <Hero />
        <ProductPreview />
        <Statement />
        <Proof />
        <Claiming />
        <Cards />
        <Reasons />
        <Records />
        <Invoices />
        <Problems />
        <Audience />
        <Questions />
        <Closing />
      </main>
      <LandingFooter />
    </>
  )
}
