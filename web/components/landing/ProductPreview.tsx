'use client'

import { useEffect, useRef, useState } from 'react'
import type { Deposit, Overview } from '@/lib/types'
import { AppHeader } from '@/components/app/AppHeader'
import { OperatorView } from '@/components/app/OperatorScreen'
import app from '@/components/app/app.module.css'
import styles from './ProductPreview.module.css'

// The real operator screen, drawn from example payments.
const SENDER = 'GATVN6CMRWCMZLGQFKNY6MZQ4VMYJ5HMBGKJ6DLHZCTQQBWMEXLXRFOZ'
const can = { claim: false, credit: false, vouch: false, challenge: false, approve: false, settle: false, expire: false }

const deposit = (id: string, amount: string, token: string, state: Deposit['state'], arrivedAt: string, more: Partial<Deposit> = {}): Deposit => ({
  id, originalTx: id, route: 'contract', token, amount, sender: SENDER, namedId: null, state, arrivedAt, timeline: [], unclaimed: null, error: null, ...more,
})
const unclaimed = (more: Partial<NonNullable<Deposit['unclaimed']>> = {}): Deposit['unclaimed'] => ({
  reason: 'no_id', needsId: false, needsApproval: false, approved: false, expiresAt: '2026-12-24T10:00:00Z', readyAt: null, refundTo: null, refundTx: null, creditTo: null, can, ...more,
})

type Example = { overview: { data: Overview; loading: boolean }; unclaimed: { data: { deposits: Deposit[] }; loading: boolean }; all: { data: { deposits: Deposit[] }; loading: boolean } }

// Times count from the moment the page opens, so the list always reads as recent.
function example(now: number): Example {
  const at = (minutes: number) => new Date(now + minutes * 60_000).toISOString()
  const waiting = [
    deposit('p1', '250', 'USDC', 'claimed', at(-3), { unclaimed: unclaimed({ readyAt: at(1437), expiresAt: at(43_197) }) }),
    deposit('p2', '80', 'XLM', 'parked', at(-6), { unclaimed: unclaimed({ expiresAt: at(43_194) }) }),
  ]
  return {
    overview: {
      loading: false,
      data: {
        network: 'testnet', shared: true, collector: '', intake: '', treasury: '', window: 86_400, expiry: 2_592_000, tokens: [], paused: false,
        balances: [
          { token: 'USDC', balance: '250', held: '250', parked: '250', unmatched: '0', waiting: '0', ok: true, problem: null },
          { token: 'XLM', balance: '80', held: '80', parked: '80', unmatched: '0', waiting: '0', ok: true, problem: null },
        ],
        counts: { unclaimed: 2, claimed: 1, refunded: 1, swept: 3 },
        watcher: { lastLedger: 6_414_521, lastRunAt: at(1440), error: null },
      },
    },
    unclaimed: { loading: false, data: { deposits: waiting } },
    all: {
      loading: false,
      data: {
        deposits: [
          ...waiting,
          deposit('p3', '120', 'USDC', 'swept', at(-9), { namedId: '1000000417' }),
          deposit('p4', '45', 'XLM', 'swept', at(-14), { namedId: '1001' }),
          deposit('p5', '600', 'USDC', 'refunded', at(-21)),
          deposit('p6', '18.5', 'USDC', 'swept', at(-26), { namedId: '1002' }),
        ],
      },
    },
  }
}

const DESIGN_WIDTH = 1280
// Below this width (app.module.css, 44rem) the preview shows the app's phone layout at full size.
const PHONE_MAX = 704

export function ProductPreview() {
  const outer = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const [data, setData] = useState<Example | null>(null)
  useEffect(() => setData(example(Date.now())), [])
  const [fit, setFit] = useState({ scale: 1, width: DESIGN_WIDTH, height: 0 })

  // Wider than a phone: lay the screen out at desktop width, then scale it down to the space available.
  // Phone: render the phone layout at the width available, unscaled.
  useEffect(() => {
    const o = outer.current
    const i = inner.current
    if (!o || !i) return
    const measure = () => {
      const width = o.clientWidth <= PHONE_MAX ? o.clientWidth : Math.max(DESIGN_WIDTH, o.clientWidth)
      const scale = o.clientWidth / width
      setFit({ scale, width, height: i.offsetHeight * scale })
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(o)
    ro.observe(i)
    return () => ro.disconnect()
  }, [])

  return (
    <section className={styles.section} aria-label="The operator screen">
      <figure className={styles.window}>
        <div className={styles.chrome} aria-hidden="true">
          <span className={styles.dots}>
            <i />
            <i />
            <i />
          </span>
          <span className={styles.url}>Rossby · Operator</span>
        </div>
        <div ref={outer} className={styles.viewport} style={{ height: fit.height || undefined }}>
          <div
            ref={inner}
            className={styles.screen}
            style={{ width: fit.width, transform: `scale(${fit.scale})` }}
            inert
            aria-hidden="true"
          >
            <AppHeader current="/operator" />
            <div className={app.main}>
              {data && <OperatorView {...data} refresh={() => {}} />}
            </div>
          </div>
        </div>
        <figcaption className="visually-hidden">
          The Rossby operator screen with example payments: two unclaimed payments waiting for their senders, the full list
          of payments, and a check of the contract&rsquo;s balance.
        </figcaption>
      </figure>
    </section>
  )
}
