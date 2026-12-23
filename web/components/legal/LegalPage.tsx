import type { ReactNode } from 'react'
import { Nav } from '@/components/site/Nav'
import { Footer, legalLinks } from '@/components/site/Footer'
import { SoonPill } from '@/components/site/SoonPill'
import styles from './legal.module.css'

type Props = { title: string } & ({ updated: string; children: ReactNode; soon?: false } | { soon: true; updated?: undefined; children?: undefined })

// A legal page, or only its title and a pill while the text is still to come.
export function LegalPage({ title, updated, soon, children }: Props) {
  return (
    <>
      <span id="top" />
      <Nav />
      <main id="main-content" className={styles.main}>
        <div className={styles.heading}>
          <h1 className={`serif ${styles.title}`}>{title}</h1>
          {soon && <SoonPill />}
        </div>
        {!soon && (
          <>
            <p className={styles.meta}>Last updated {updated}. This page has not been reviewed by a lawyer.</p>
            <div className={styles.body}>{children}</div>
          </>
        )}
      </main>
      <Footer legal={legalLinks} />
    </>
  )
}
