'use client'

import { useRouter } from 'next/navigation'
import { FindPayment } from './FindPayment'
import s from './public.module.css'

export function ClaimStart() {
  const router = useRouter()
  return (
    <main id="main-content" className={`${s.main} ${s.narrow}`}>
      <h1 className={`serif ${s.title}`}>Find a missing payment</h1>
      <p className={s.subtitle}>
        If you paid and it never showed up, paste the transaction hash. You’ll see where the money is and how to get it
        back or have it counted.
      </p>
      <section className={s.card} aria-label="Find a payment">
        <FindPayment onFind={(hash) => router.push(`/claim/${hash}`)} />
      </section>
    </main>
  )
}
