/* eslint-disable @next/next/no-img-element -- illustrations already at their final size */
import Link from 'next/link'
import { ArrowsClockwise, ArrowsLeftRight, ArrowUpRight, CaretDown, CreditCard, PaperPlaneTilt, Receipt, SealCheck, Vault, Wallet } from '@phosphor-icons/react/dist/ssr'
import styles from './landing.module.css'

const Dots = () => (
  <>
    <i />
    <i />
    <i />
  </>
)

export function Statement() {
  return (
    <section id="how" className={styles.statement}>
      <p>
        The memo says which customer paid. If it&rsquo;s missing, the sender can claim the payment.
      </p>
    </section>
  )
}

export function Proof() {
  const pages = [
    {
      text: 'Blockchain.com tries to recover payments of $100 or more, keeps 10% of what it recovers, and says it may take 3+ months.',
      who: 'Blockchain.com',
      where: 'Support page on crypto recovery',
      href: 'https://support.blockchain.com/hc/en-us/articles/8219099905436-Crypto-Recovery-for-Unsupported-or-Incorrect-Transfers',
    },
    {
      text: 'MoonPay says it may not be able to recover crypto sent to it without the memo.',
      who: 'MoonPay',
      where: 'Help page on memos',
      href: 'https://support.moonpay.com/customers/docs/destination-tag-memo',
    },
  ]
  return (
    <section className={styles.quotes}>
      <div className={styles.dashes} aria-hidden="true" />
      <p className="eyebrow">Today</p>
      <h2 className={`serif ${styles.precedentTitle}`}>What a missing memo costs</h2>
      <ul role="list" className={`${styles.quoteRow} ${styles.quotePair}`} tabIndex={0} aria-label="What a missing memo costs">
        {pages.map((p) => (
          <li key={p.who} className={styles.quoteCard}>
            <p className={`serif ${styles.quoteText}`}>{p.text}</p>
            <div>
              <p className={styles.quoteWho}>
                <strong>{p.who}</strong>
                <span>{p.where}</span>
              </p>
              <p className={styles.quoteFix}>
                <a href={p.href} target="_blank" rel="noreferrer" className={styles.quoteLink} aria-label={`Read the ${p.who} page (opens in a new tab)`}>
                  Read the page <ArrowUpRight size={14} weight="bold" aria-hidden="true" />
                </a>
              </p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function Claiming() {
  const steps = [
    ['Payment arrived', 'No memo'],
    ['Set aside', 'Public record on Stellar'],
    ['Claimed', 'Signed by the sender'],
    ['Sent back', 'To the account that paid'],
  ]
  return (
    <section className={styles.wrap}>
      <div className={styles.duskPanel}>
        <div className={styles.panelCopy}>
          <p className="eyebrow">Claims</p>
          <div className={styles.panelBottom}>
            <h2 className={`serif ${styles.panelTitle} ${styles.duskInk}`}>
              The sender chooses where the money goes, then signs
            </h2>
          </div>
        </div>

        <div className={styles.appWindow}>
          <div className={styles.windowBar}>
            <span className={styles.dots} aria-hidden="true">
              <Dots />
            </span>
            Payment record
          </div>
          <div className={styles.windowBody}>
            <p className={styles.traceLabel}>
              Example from <strong>GATV&hellip;RFOZ</strong>
            </p>
            <p className={`serif ${styles.traceAmount}`}>250 USDC</p>
            <ol role="list" className={styles.steps}>
              {steps.map(([name, detail]) => (
                <li key={name}>
                  <span>{name}</span>
                  <span>{detail}</span>
                </li>
              ))}
            </ol>
          </div>
          <ul role="list" className={styles.badges}>
            <li>Same token and amount</li>
            <li>Refunded only once</li>
          </ul>
        </div>
      </div>
    </section>
  )
}

export function Cards() {
  const cards = [
    {
      art: '/illustrations/addresses.svg',
      title: 'Send it back',
      body: 'The same token and amount, to the account that paid.',
    },
    {
      art: '/illustrations/sweep.svg',
      title: 'Use it for my account or invoice',
      body: 'The sender gives the memo or invoice number.',
    },
  ]
  return (
    <section className={`${styles.wrap} ${styles.twoCards}`} aria-label="What the sender can choose">
      {cards.map((c) => (
        <article key={c.title} className={styles.artCard}>
          <div className={styles.art} aria-hidden="true">
            <img src={c.art} alt="" />
          </div>
          <h3 className={`serif ${styles.cardTitle}`}>{c.title}</h3>
          <p className={styles.cardBody}>{c.body}</p>
        </article>
      ))}
    </section>
  )
}

export function Reasons() {
  const cards = [
    { icon: PaperPlaneTilt, title: 'The sender pays as usual', body: 'Any Stellar wallet or exchange works.' },
    {
      icon: ArrowsClockwise,
      title: 'Each payment counts once',
      body: 'The contract refuses a second refund.',
    },
    { icon: Vault, title: 'Refunds go to the sender', body: 'The contract allows no other destination.' },
    {
      icon: SealCheck,
      title: 'Large refunds wait for you',
      body: 'During the claim period, they need your approval.',
    },
  ]
  return (
    <section className={styles.hall}>
      <div className={styles.hallCopy}>
        <p className="eyebrow">Why businesses use it</p>
        <h2 className={`serif ${styles.hallTitle}`}>
          Every payment <em>credited</em> or <em>returned</em>
        </h2>
        <Link href="/operator" className={`btn btn-ink ${styles.panelAction}`}>
          Open app
        </Link>
      </div>
      <ol role="list" className={styles.stack}>
        {cards.map((c, i) => (
          <li key={c.title} className={styles.stackCard} style={{ top: `calc(7rem + ${i} * 1.875rem)` }}>
            <span className={styles.iconBlob} aria-hidden="true">
              <c.icon size={24} weight="fill" />
            </span>
            <h3 className={`serif ${styles.cardTitle}`}>{c.title}</h3>
            <p className={styles.cardBody}>{c.body}</p>
          </li>
        ))}
      </ol>
    </section>
  )
}

function Doc({ title, place, fields, foot }: { title: string; place: string; fields: [string, string][]; foot?: string }) {
  return (
    <article className={`${styles.doc} ${place}`}>
      <div className={styles.docBar} aria-hidden="true">
        <Dots />
      </div>
      <h3 className={styles.docTitle}>{title}</h3>
      <dl className={styles.docFields}>
        {fields.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {foot && <p className={styles.docFoot}>{foot}</p>}
    </article>
  )
}

export function Records() {
  return (
    <section id="ledger" className={styles.wrap}>
      <div className={styles.rustPanel}>
        <div className={styles.panelCopy}>
          <p className="eyebrow">Receipts</p>
          <div className={styles.panelBottom}>
            <h2 className={`serif ${styles.panelTitle} ${styles.rustInk}`}>Check any payment against Stellar</h2>
            <p className={`${styles.panelLead} ${styles.rustInk2}`}>
              Paste a transaction to see where the money is.
            </p>
            <Link href="/claim" className={`btn btn-ink ${styles.panelAction}`}>
              Find a payment
            </Link>
          </div>
        </div>
        <div className={styles.docs} role="group" aria-label="An example payment beside its record in Rossby">
          <Doc
            title="On Stellar"
            place={styles.docBack}
            fields={[['Sender', 'GATV…RFOZ'], ['Amount', '250 USDC'], ['Memo', 'None']]}
          />
          <Doc
            title="In Rossby"
            place={styles.docFront}
            fields={[['Sender', 'GATV…RFOZ'], ['Amount', '250 USDC'], ['Reason', 'No memo'], ['Status', 'Sent back'], ['Paid to', 'GATV…RFOZ']]}
            foot="Matches the original payment"
          />
        </div>
      </div>
    </section>
  )
}

export function Invoices() {
  const row = ['120 USDC', '45 XLM', '900 USDC', '18.50 USDC', '300 XLM', '64 USDC', '2,400 USDC', '75 XLM', '310 USDC', '12 USDC']
    .map((amount, i) => `Invoice ${1000000417 + i * 1306} · ${amount}`)
  return (
    <section className={styles.precedent}>
      <p className="eyebrow">Invoices</p>
      <h2 className={`serif ${styles.precedentTitle}`}>Every invoice has its own payment address</h2>
      <p className={styles.precedentLead}>
        If someone sends too much, the extra is held for them.
      </p>
      <div className={styles.panelAction}>
        <Link href="/invoices" className="btn btn-ink">
          See invoices
        </Link>
      </div>
      <div className={styles.marquee} aria-hidden="true">
        <ul className={styles.marqueeTrack}>
          {[...row, ...row].map((a, i) => (
            <li key={i} className={styles.chip}>
              <span className={styles.chipMark} />
              {a}
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

export function Problems() {
  const problems = [
    {
      text: 'Nobody can tell whose payment it is.',
      name: 'Missing memo',
      fix: 'The sender signs to get it back, or gives the memo.',
    },
    {
      text: 'The sending account belongs to the exchange, so it doesn’t say who paid.',
      name: 'Payment from an exchange',
      fix: 'The exchange gives its customer’s memo, and Rossby builds it into the refund address.',
    },
    {
      text: 'The invoice number is right, but nothing is owed.',
      name: 'Invoice already paid',
      fix: 'The payment is held, and its sender can take it back.',
    },
  ]
  return (
    <section className={styles.quotes}>
      <div className={styles.dashes} aria-hidden="true" />
      <p className="eyebrow">What it handles</p>
      <h2 className={`serif ${styles.precedentTitle}`}>Three payment problems</h2>
      <ul role="list" className={styles.quoteRow} tabIndex={0} aria-label="Payment problems">
        {problems.map((p) => (
          <li key={p.name} className={styles.quoteCard}>
            <p className={`serif ${styles.quoteText}`}>{p.text}</p>
            <div>
              <p className={styles.quoteWho}>
                <strong>{p.name}</strong>
              </p>
              <p className={styles.quoteFix}>
                {p.fix}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function Audience() {
  const cards = [
    { icon: Wallet, title: 'Wallets that hold customers’ money', body: 'Let customers take back payments sent without a memo.' },
    { icon: CreditCard, title: 'Payment companies', body: 'Match payments to customers.' },
    { icon: ArrowsLeftRight, title: 'Smaller exchanges', body: 'Confirm which customer made a payment.' },
    { icon: Receipt, title: 'Businesses that invoice', body: 'See which invoices are paid, part paid or overpaid.' },
  ]
  return (
    <section id="builders" className={styles.wrapNarrow}>
      <div className={styles.darkPanel}>
        <div className={styles.darkCopy}>
          <p className={`eyebrow ${styles.onDark}`}>Who it&rsquo;s for</p>
          <div>
            <h2 className={`serif ${styles.darkTitle}`}>Businesses that take payments on Stellar</h2>
          </div>
        </div>
        <ul role="list" className={styles.blackGrid}>
          {cards.map((c) => (
            <li key={c.title} className={styles.blackCard}>
              <span className={styles.blackIcon} aria-hidden="true">
                <c.icon size={26} weight="fill" />
              </span>
              <div>
                <h3 className={`serif ${styles.blackTitle}`}>{c.title}</h3>
                <p className={styles.blackBody}>{c.body}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

export function Questions() {
  const items = [
    { q: 'Can someone else claim my payment?', a: 'No. The account that sent it has to sign. An exchange can register a separate key for this.' },
    {
      q: 'What if nobody claims it?',
      a: 'After the claim period, it can go back to its sender. If it came from an exchange that hasn’t named the customer, the business approves it first.',
    },
    {
      q: 'What if I paid from an exchange?',
      a: 'Send your exchange the payment link. Once it confirms your memo, the refund goes there with the memo built into the address.',
    },
    { q: 'Which wallet can I use?', a: 'Varial, in your browser or on your phone.' },
    { q: 'Does this move real money?', a: 'No. Rossby runs on Stellar testnet.' },
  ]
  return (
    <section id="faq" className={styles.faq}>
      <div>
        <p className="eyebrow">FAQ</p>
        <h2 className={`serif ${styles.faqTitle}`}>Common questions</h2>
        <Link href="/operator" className={`btn btn-ink btn-sm ${styles.panelAction}`}>
          Open app
        </Link>
      </div>
      <div className={styles.faqList}>
        {items.map((it) => (
          <details key={it.q} className={styles.faqItem}>
            <summary>
              <span className="serif">{it.q}</span>
              <CaretDown size={16} weight="bold" aria-hidden="true" className={styles.caret} />
            </summary>
            <p>{it.a}</p>
          </details>
        ))}
      </div>
    </section>
  )
}

export function Closing() {
  return (
    <section className={styles.wrapNarrow}>
      <div className={styles.cta} style={{ backgroundImage: 'url(/textures/paper.jpg)' }}>
        <p className="eyebrow">Get started</p>
        <h2 className={`serif ${styles.ctaTitle}`}>Try it with your own wallet</h2>
        <p className={styles.ctaLead}>Send test XLM without a memo, then get it back.</p>
        <div className={styles.ctaActions}>
          <Link href="/operator" className="btn btn-accent">
            Open app
          </Link>
          <Link href="/claim" className="btn btn-paper">
            Find a payment
          </Link>
        </div>
      </div>
    </section>
  )
}
