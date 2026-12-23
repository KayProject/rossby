import { PillLink } from '@/components/kit/PillButton'
import styles from './landing.module.css'

export function Statement() {
  return (
    <section id="how" className={styles.statement}>
      <p>
        Many customers can pay into one business address, so each payment carries a number that says who it&rsquo;s
        from. Rossby reads the number and credits the customer. When the number is missing, it finds the sender and
        lets them decide.
      </p>
    </section>
  )
}

export function Choice() {
  return (
    <section className={styles.wrap} aria-labelledby="choice-title">
      <h2 id="choice-title" className={`serif ${styles.choiceTitle}`}>
        The sender signs, and the money goes where they choose
      </h2>
      <div className={styles.choice}>
        <div className={styles.option}>
          <h3 className="serif">Send it back</h3>
          <p>The payment returns to the account it came from, in the same token and the same amount.</p>
        </div>
        <div className={`${styles.option} ${styles.optionUse}`}>
          <h3 className="serif">Use it for my account or invoice</h3>
          <p>They add the number they forgot, and the payment counts as if it had been there from the start.</p>
        </div>
      </div>
    </section>
  )
}

export function Lookup() {
  const rows = [
    ['Sender', 'GATV…RFOZ'],
    ['Amount', '250'],
    ['Token', 'USDC'],
  ]
  return (
    <section id="find" className={styles.wrap}>
      <div className={`${styles.panel} ${styles.dusk}`}>
        <div className={styles.copy}>
          <h2 className={`serif ${styles.title}`}>Look up a payment and see where it is</h2>
          <p className={styles.lead}>
            Paste the transaction and see who sent it, what has happened to it and what comes next. The page checks each
            detail against the original payment on Stellar.
          </p>
          <PillLink href="/claim">Find a payment</PillLink>
        </div>
        <figure className={styles.sheet}>
          <figcaption className="visually-hidden">An example lookup, checked against the original payment</figcaption>
          <p className={styles.sheetLabel}>Example transaction</p>
          <p className={styles.field}>9f2c41d07be3&hellip;a81d6</p>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Detail</th>
                <th scope="col">On record</th>
                <th scope="col">Original</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([k, v]) => (
                <tr key={k}>
                  <th scope="row">{k}</th>
                  <td>{v}</td>
                  <td className={styles.match}>Matches</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className={styles.sheetFoot}>Waiting for its sender to sign</p>
        </figure>
      </div>
    </section>
  )
}

export function Invoices() {
  return (
    <section id="invoices" className={styles.wrap}>
      <div className={`${styles.panel} ${styles.rust} ${styles.flip}`}>
        <figure className={styles.sheet}>
          <figcaption className="visually-hidden">
            An example invoice for 120 USDC, paid with 150 USDC, with the extra 30 USDC going back to the sender
          </figcaption>
          <div className={styles.sheetHead}>
            <p className={styles.sheetLabel}>Example invoice for 120 USDC</p>
            <span className={styles.paid}>Paid</span>
          </div>
          <p className={`serif ${styles.sum}`}>150 USDC arrived</p>
          <div className={styles.split}>
            <p className={styles.splitDue}>
              <strong>120<span className="visually-hidden"> USDC</span></strong>
              <span>pays the invoice</span>
            </p>
            <p className={styles.splitExtra}>
              <strong>30<span className="visually-hidden"> USDC</span></strong>
              <span>goes back</span>
            </p>
          </div>
        </figure>
        <div className={styles.copy}>
          <h2 className={`serif ${styles.title}`}>Invoices that match themselves</h2>
          <p className={styles.lead}>
            Each invoice gets its own payment address. When the money arrives, the invoice is marked paid. If someone
            sends too much, the invoice takes what it was owed and the extra is set aside for the sender.
          </p>
          <PillLink href="/invoices">See the invoices</PillLink>
        </div>
      </div>
    </section>
  )
}

export function Exchanges() {
  return (
    <section id="exchanges" className={styles.wrap}>
      <div className={`${styles.panel} ${styles.dark}`}>
        <div className={styles.copy}>
          <h2 className={`serif ${styles.title}`}>Exchanges get refunds back to the right customer</h2>
          <p className={styles.lead}>
            An exchange sends from one account shared by all its customers. The exchange confirms whose payment it was,
            and the refund goes back with that customer&rsquo;s number attached.
          </p>
          <PillLink href="/custodian">Open the exchange view</PillLink>
        </div>
        <figure className={styles.route}>
          <figcaption className="visually-hidden">
            An example refund that keeps customer number 48213 from the exchange&rsquo;s confirmation to its arrival
          </figcaption>
          <ol role="list">
            <li>
              <span>The exchange confirms</span>
              <strong>Customer 48213</strong>
            </li>
            <li>
              <span>Rossby returns 250 USDC with</span>
              <strong>Customer 48213</strong>
            </li>
            <li>
              <span>The exchange credits</span>
              <strong>Customer 48213</strong>
            </li>
          </ol>
        </figure>
      </div>
    </section>
  )
}

export function Closing() {
  return (
    <section className={styles.closing}>
      <h2 className={`serif ${styles.closingTitle}`}>Send a payment with no name and watch it come back</h2>
      <div className={styles.closingActions}>
        <PillLink href="/operator">Open the demo</PillLink>
        <PillLink href="/claim" variant="ghost" chip={false}>
          Find a payment
        </PillLink>
      </div>
    </section>
  )
}
