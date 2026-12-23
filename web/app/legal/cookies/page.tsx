import type { Metadata } from 'next'
import { LegalPage } from '@/components/legal/LegalPage'

export const metadata: Metadata = {
  title: 'Cookie policy',
  description: 'Rossby sets no cookies. It saves one setting in your browser.',
  alternates: { canonical: '/legal/cookies' },
}

export default function Cookies() {
  return (
    <LegalPage title="Cookie policy" updated="23 December 2026">
      <p>Rossby sets no cookies. It has no analytics, advertising or tracking.</p>

      <h2>What is saved in your browser</h2>
      <p>
        When you close the cookie notice, your browser saves <code>rossby-cookie-notice</code> with the value{' '}
        <code>closed</code>, so the notice doesn&rsquo;t come back. It stays on your device and is not sent to us.
      </p>

      <h2>Removing it</h2>
      <p>Clear this site&rsquo;s data in your browser settings. The notice will appear again on your next visit.</p>

      <h2>If this changes</h2>
      <p>
        Anything that needs your consent, such as analytics, would stay off until you agree to it, and this page would
        name it.
      </p>
    </LegalPage>
  )
}
