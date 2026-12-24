/* eslint-disable @next/next/no-img-element -- illustrations already at their final size */
import Link from 'next/link'
import { ArrowsClockwise, ArrowsLeftRight, CaretDown, CreditCard, PaperPlaneTilt, Receipt, SealCheck, Vault, Wallet } from '@phosphor-icons/react/dist/ssr'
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
        Many customers can pay into one business address, so each payment carries a number that says who it&rsquo;s
        from. Rossby reads the number and credits the customer. When the number is missing, the sender can claim the
        payment.
      </p>
    </section>
  )
}

export function Claiming() {
  const steps = [
    ['Payment arrived', 'No customer number'],
    ['Set aside', 'Public record on Stellar'],
    ['Claimed', 'Signed by the sender'],
    ['Sent back', 'To the account that paid'],
  ]
  return (
    <section className={styles.wrap}>
      <div className={styles.duskPanel}>
        <div className={styles.panelCopy}>
          <p className="eyebrow">Claiming a payment</p>
          <div className={styles.panelBottom}>
            <h2 className={`serif ${styles.panelTitle} ${styles.duskInk}`}>
              The sender signs, and the money goes where they choose
            </h2>
            <p className={`${styles.panelLead} ${styles.duskInk2}`}>
              A claim needs a signature from the account that sent the payment. The sender asks for the money back, or
              gives the customer or invoice number they left out.
            </p>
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
            <p className={styles.traceMeta}>Sent without a customer number</p>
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
            <li>Signed by the sender</li>
            <li>Same token and amount</li>
            <li>Public record on Stellar</li>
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
      body: 'The payment returns to the account it came from, in the same token and the same amount.',
    },
    {
      art: '/illustrations/sweep.svg',
      title: 'Use it for my account or invoice',
      body: 'The sender adds the missing number, and the payment counts toward that customer or invoice.',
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
    { icon: PaperPlaneTilt, title: 'The sender pays as usual', body: 'They can use any Stellar wallet or exchange.' },
    {
      icon: ArrowsClockwise,
      title: 'Each payment counts once',
      body: 'The contract refuses a second receipt or a second refund for the same payment.',
    },
    { icon: Vault, title: 'Refunds go to the sender', body: 'The contract accepts no other destination.' },
    {
      icon: SealCheck,
      title: 'Large refunds wait for you',
      body: 'During the claim period, they leave only after you approve them.',
    },
  ]
  return (
    <section className={styles.hall}>
      <div className={styles.hallCopy}>
        <p className="eyebrow">Why businesses use it</p>
        <h2 className={`serif ${styles.hallTitle}`}>
          Every payment <em>credited</em> or <em>returned</em>
        </h2>
        <p className={styles.hallLead}>
          Your team no longer has to work out who sent a payment, check their claim and return it by hand.
        </p>
        <Link href="/operator" className="btn btn-ink">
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
              Paste a transaction to see who sent it, what has happened to it and what comes next. The page compares the
              record with the original payment.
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
            fields={[['Sender', 'GATV…RFOZ'], ['Amount', '250 USDC'], ['Number', 'None']]}
          />
          <Doc
            title="In Rossby"
            place={styles.docFront}
            fields={[['Sender', 'GATV…RFOZ'], ['Amount', '250 USDC'], ['Reason', 'No customer number'], ['Status', 'Sent back'], ['Paid to', 'GATV…RFOZ']]}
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
        When the money arrives, the invoice is marked paid. If someone sends too much, the invoice takes what it was
        owed and the rest is set aside for the sender.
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
      text: 'A customer pays and leaves out their number, so nobody can tell whose payment it is.',
      name: 'Missing number',
      where: 'The payment names no customer or invoice',
      fix: 'The contract holds the payment. Its sender signs to get it back, or adds the number.',
    },
    {
      text: 'A customer pays from an exchange. The sending account belongs to the exchange, so it doesn’t say who paid.',
      name: 'Payment from an exchange',
      where: 'One account sends for many customers',
      fix: 'The exchange confirms its customer, and the refund goes back with that customer’s number attached.',
    },
    {
      text: 'Someone pays an invoice that has already been paid.',
      name: 'Invoice already paid',
      where: 'The number is right, but nothing is owed',
      fix: 'The payment is set aside, and its sender can ask for it back.',
    },
  ]
  return (
    <section className={styles.quotes}>
      <div className={styles.dashes} aria-hidden="true" />
      <p className="eyebrow">What it handles</p>
      <h2 className={`serif ${styles.precedentTitle}`}>Three payment problems Rossby handles</h2>
      <p className={styles.precedentLead}>Here is each one, and what happens to the money.</p>
      <ul role="list" className={styles.quoteRow} tabIndex={0} aria-label="Payment problems">
        {problems.map((p) => (
          <li key={p.name} className={styles.quoteCard}>
            <p className={`serif ${styles.quoteText}`}>{p.text}</p>
            <div>
              <p className={styles.quoteWho}>
                <strong>{p.name}</strong>
                <span>{p.where}</span>
              </p>
              <p className={styles.quoteFix}>
                <strong>With Rossby.</strong> {p.fix}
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
    {
      icon: ArrowsLeftRight,
      title: 'Exchanges',
      body: 'Confirm which customer made a payment, so the refund arrives with their number attached.',
    },
    { icon: Wallet, title: 'Wallets', body: 'Help users recover payments sent without a number.' },
    { icon: CreditCard, title: 'Payment companies', body: 'Match payments to customers and set aside the ones that don’t match.' },
    { icon: Receipt, title: 'Businesses that invoice', body: 'See which invoices are paid, part paid or overpaid.' },
  ]
  return (
    <section id="builders" className={styles.wrapNarrow}>
      <div className={styles.darkPanel}>
        <div className={styles.darkCopy}>
          <p className={`eyebrow ${styles.onDark}`}>Who it&rsquo;s for</p>
          <div>
            <h2 className={`serif ${styles.darkTitle}`}>Businesses that take payments on Stellar</h2>
            <p className={styles.darkLead}>
              Rossby credits the payments that carry a number, and holds the rest until their senders decide.
            </p>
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
    { q: 'Can someone else claim my payment?', a: 'No. The account that sent it has to sign the claim. An exchange can register a separate key to sign for its account.' },
    {
      q: 'What if nobody claims it?',
      a: 'After the claim period, the payment can go back to its sender. If it came from an exchange that hasn’t named the customer, the business approves it first.',
    },
    {
      q: 'What if I paid from an exchange?',
      a: 'Send the exchange the payment link. Once it confirms your customer number, the refund goes back to the exchange with your number attached.',
    },
    { q: 'Which wallet can I use?', a: 'Varial, as a browser extension or on your phone.' },
    { q: 'Does this move real money?', a: 'Not yet. Rossby runs on Stellar testnet.' },
  ]
  return (
    <section id="faq" className={styles.faq}>
      <div>
        <p className="eyebrow">FAQ</p>
        <h2 className={`serif ${styles.faqTitle}`}>Common questions</h2>
        <p className={styles.faqLead}>Claims, exchanges, wallets and test money.</p>
        <Link href="/operator" className="btn btn-ink btn-sm">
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
        <p className={styles.ctaLead}>Connect Varial, send test XLM without a number and get it back.</p>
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
