import type { Metadata } from 'next'
import { LegalPage } from '@/components/legal/LegalPage'

export const metadata: Metadata = {
  title: 'Cookie policy',
  description: 'Rossby sets one cookie, which keeps your demo payments yours, and saves a few settings in your browser.',
  alternates: { canonical: '/legal/cookies' },
}

export default function Cookies() {
  return (
    <LegalPage title="Cookie policy" updated="24 December 2026">
      <p>Rossby has no analytics, advertising or tracking. The hosted demo sets one cookie that it needs to work.</p>

      <h2>The cookie</h2>
      <p>
        <code>rossby-browser</code> holds a random number. It is set when you send a test payment, create an invoice or
        sign something, so that other visitors can&rsquo;t approve, hold or use what you started. It says nothing about
        who you are and lasts 30 days. A copy of Rossby running on your own computer doesn&rsquo;t set it.
      </p>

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

      <h2>Removing it</h2>
      <p>
        Clear this site&rsquo;s data in your browser settings. The notice will appear again on your next visit, and a
        connected phone will need to connect again.
      </p>

      <h2>If this changes</h2>
      <p>
        Anything that needs your consent, such as analytics, would stay off until you agree to it, and this page would
        name it.
      </p>
    </LegalPage>
  )
}
