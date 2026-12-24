import type { Metadata } from 'next'
import { Nav } from '@/components/site/Nav'
import { Footer } from '@/components/site/Footer'
import { PillLink } from '@/components/kit/PillButton'
import styles from '@/components/legal/legal.module.css'

export const metadata: Metadata = { title: 'Page not found', robots: { index: false } }

export default function NotFound() {
  return (
    <>
      <span id="top" />
      <Nav />
      <main id="main-content" className={styles.main}>
        <h1 className={`serif ${styles.title}`}>There&rsquo;s no page here</h1>
        <div className={styles.actions}>
          <PillLink href="/claim">Find a payment</PillLink>
          <PillLink href="/" variant="ghost" chip={false}>
            Home page
          </PillLink>
        </div>
      </main>
      <Footer />
    </>
  )
}
