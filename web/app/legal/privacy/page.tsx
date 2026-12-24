import type { Metadata } from 'next'
import Link from 'next/link'
import { LegalPage } from '@/components/legal/LegalPage'

export const metadata: Metadata = {
  title: 'Privacy policy',
  description: 'What the Rossby demo stores and who else receives it.',
  alternates: { canonical: '/legal/privacy' },
}

export default function Privacy() {
  return (
    <LegalPage title="Privacy policy" updated="24 December 2026">
      <p>
        Rossby is operated by NAMITE STUDIOS, which works remotely. The site has no accounts, analytics, advertising or
        session recording. It stores the payment records the demo needs to work.
      </p>

      <h2>What the demo stores</h2>
      <ul>
        <li>
          Payments sent to the demo&rsquo;s addresses: the sender&rsquo;s Stellar address, amount, token, time,
          transaction, and any customer or invoice number.
        </li>
        <li>What happened to each payment, such as a claim, a credit request or a refund.</li>
        <li>Invoices created in the demo, including the amount. The hosted demo doesn&rsquo;t keep notes.</li>
      </ul>
      <p>
        The demo shows these records to anyone who opens it.
      </p>

      <h2>What is public on Stellar</h2>
      <p>
        Payments, claims, customer numbers and refunds are also written to Stellar testnet. That network is public, and
        neither you nor we can delete or change what it has recorded.
      </p>

      <h2>Your wallet</h2>
      <p>
        If you connect Varial, it shares your public address so the site can prepare a transaction for you to sign.
        Your secret key stays in the wallet.
      </p>
      <p>
        If you connect Varial on your phone, the page and the app talk through WalletConnect, a separate service run by
        Reown. It receives your IP address, your browser and system type, this site&rsquo;s address, a connection
        number kept in your browser, and the time and kind of each message. What the messages say, including your address
        and the transaction to sign, is encrypted between the page and your phone.
        Varial may also check this site&rsquo;s address, and each transaction, with its own security service. Nothing is
        sent to WalletConnect unless you choose to connect a phone.
      </p>

      <h2>Who else receives data</h2>
      <p>
        When you open a payment, your browser reads the original transaction from Horizon, a Stellar network service.
        If you connect a wallet, it also reads that account&rsquo;s test balance there. Horizon&rsquo;s operator receives your IP address and what was looked up. If you ask for free test XLM, your browser sends your public address to Friendbot, Stellar&rsquo;s test money service. Our server sends signed
        transactions to a Stellar RPC service, which passes them to the network.
      </p>
      <p>Fonts are served from this site, so loading a page doesn&rsquo;t send your IP address to a font company.</p>

      <h2>Hosting and limits</h2>
      <p>
        The site runs on Vercel and its payment service on Render. Both receive your IP address when you use the demo.
        The payment service also counts actions by IP address, in memory only, to stop anyone overusing the demo.
        The counts cover one hour and are lost when the service restarts.
      </p>

      <h2>In your browser</h2>
      <p>
        The hosted demo sets one cookie it needs to work, and saves a few settings in your browser. Both are described in the{' '}
        <Link href="/legal/cookies">cookie policy</Link>.
      </p>

      <h2>How long records are kept</h2>
      <p>
        Records stay in the demo&rsquo;s database until its service restarts, and are then read back from Stellar. Records on
        Stellar testnet follow that network&rsquo;s own schedule.
      </p>

      <h2>Changes</h2>
      <p>When this policy changes, the date at the top of this page changes too.</p>

      <h2>Contact</h2>
      <p>
        Questions about your data go to NAMITE STUDIOS at <a href="mailto:hello@namite.xyz">hello@namite.xyz</a>.
      </p>
    </LegalPage>
  )
}
