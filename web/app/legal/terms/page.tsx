import type { Metadata } from 'next'
import { LegalPage } from '@/components/legal/LegalPage'

export const metadata: Metadata = {
  title: 'Terms of service',
  description: 'The terms for using the Rossby website and testnet demo.',
  alternates: { canonical: '/legal/terms' },
}

export default function Terms() {
  return (
    <LegalPage title="Terms of service" updated="23 December 2026">
      <p>
        Rossby is operated by NAMITE Studios, which works remotely. These terms cover this website and its demo.
      </p>

      <h2>What the demo is</h2>
      <p>
        Rossby runs on Stellar testnet, a public network for testing. The XLM and USDC shown here are test tokens with no
        monetary value. The demo does not move real money, hold funds for you or provide a financial service.
      </p>
      <p>Only send testnet tokens to the addresses shown on this site. Anything sent on another network may be lost.</p>

      <h2>Signing with your wallet</h2>
      <p>
        Some actions ask your wallet to sign a transaction. Read it before you approve it. Rossby never asks for your
        secret key or recovery phrase. A signed transaction that has been accepted by the network can&rsquo;t be undone.
      </p>

      <h2>Using the site</h2>
      <p>
        You can use the site and demo freely. Please don&rsquo;t try to disrupt the site, overload the test network
        through it, or reach parts of the system it doesn&rsquo;t open to you. Don&rsquo;t put personal or confidential
        information in invoice notes.
      </p>

      <h2>No warranty</h2>
      <p>
        The site and demo are provided as they are, without a promise that they are accurate, available or fit for a
        particular purpose. The contract has not been audited, and testnet can be reset at any time. Don&rsquo;t use the
        demo to run a real business.
      </p>

      <h2>Code and names</h2>
      <p>
        The code is available under the MIT license. Stellar, USDC and Varial are names that belong to their owners,
        and their use here doesn&rsquo;t mean those owners endorse Rossby.
      </p>

      <h2>Governing law</h2>
      <p>These terms are governed by the laws of the Federal Republic of Nigeria.</p>

      <h2>Changes</h2>
      <p>When these terms change, the date at the top of this page changes too.</p>

      <h2>Contact</h2>
      <p>
        Questions about these terms go to NAMITE Studios at <a href="mailto:hello@namite.xyz">hello@namite.xyz</a>.
      </p>
    </LegalPage>
  )
}
