import type { Metadata } from 'next'
import { LegalPage } from '@/components/legal/LegalPage'

export const metadata: Metadata = {
  title: 'Cookie policy',
  description: 'Rossby sets no cookies. It saves a few settings in your browser.',
  alternates: { canonical: '/legal/cookies' },
}

export default function Cookies() {
  return (
    <LegalPage title="Cookie policy" updated="24 December 2026">
      <p>Rossby sets no cookies. It has no analytics, advertising or tracking. A few settings are saved in your browser, listed here.</p>

      <h2>What is saved in your browser</h2>
      <p>
        When you close the cookie notice, your browser saves <code>rossby-cookie-notice</code> with the value{' '}
        <code>closed</code>, so the notice doesn&rsquo;t come back. It stays on your device and is not sent to us.
      </p>

      <p>
        If you connect a wallet on your phone or disconnect one, your browser saves your choice as{' '}
        <code>rossby-wallet</code>. A phone connection also saves its session and encryption keys in a browser database
        named <code>WALLET_CONNECT_V2_INDEXED_DB</code>, so it survives a reload. Disconnecting ends the session.
      </p>

      <p>
        When you create an invoice, your browser saves its number and a key under <code>rossby-invoices</code>, so that
        only you can cancel it. The key is sent to us only when you cancel.
      </p>

      <h2>Removing it</h2>
      <p>
        Clear this site&rsquo;s data in your browser settings. The notice will appear again on your next visit, a
        connected phone will need to connect again, and you won&rsquo;t be able to cancel invoices you created.
      </p>

      <h2>If this changes</h2>
      <p>
        Anything that needs your consent, such as analytics, would stay off until you agree to it, and this page would
        name it.
      </p>
    </LegalPage>
  )
}
