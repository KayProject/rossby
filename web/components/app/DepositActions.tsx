'use client'

import type { Action, Deposit, Overview } from '@/lib/types'
import { call } from '@/components/public/api'
import { PhoneAsk } from '@/components/public/PhoneLink'
import { sign } from '@/components/public/signer'
import { useWallet } from '@/components/public/wallet'
import { ActionButton } from './ActionButton'
import { duration, formatAmount } from './format'

// The operator's choices for one unclaimed payment, taken from what the contract allows now.
export function DepositActions({ deposit, overview, onDone }: { deposit: Deposit; overview: Overview; onDone: () => void }) {
  const can = deposit.unclaimed?.can
  const wallet = useWallet()
  if (!can) return null
  const u = deposit.unclaimed!
  const sum = `${formatAmount(deposit.amount)} ${deposit.token}`
  const shared = { onDone }
  // On a shared site, approving and holding are signed by the wallet that sent the payment.
  const mine = !overview.shared || (wallet.testnet && wallet.address === deposit.sender)
  const ask = (action: Action) => () => call('/api/actions', { action, deposit: deposit.id })
  const decide = (action: Action) => (overview.shared ? () => sign({ action, deposit: deposit.id }, deposit.sender) : ask(action))
  const waiting = overview.shared && wallet.via === 'phone' ? <PhoneAsk /> : null
  // A pause stops payouts; hold and approve stay available.
  const pays = !overview.paused
  // Whether nothing can be sent back until someone approves it.
  const needed = u.needsApproval || deposit.state === 'challenged' || (u.needsId && !u.refundTo)
  // Before a claim, approval only matters for an exchange payment with no customer named.
  const approvable = mine && can.approve && (deposit.state !== 'parked' || (u.needsId && !u.refundTo))
  // The one move most likely to be wanted is solid, the rest are quiet.
  const main = pays && can.settle ? 'settle' : pays && can.expire ? 'expire' : approvable && needed ? 'approve' : null
  const look = (name: string) => (main === name ? 'solid' : 'ghost')
  return (
    <>
      {pays && can.settle && (
        <ActionButton {...shared} variant={look('settle')} run={ask('settle')} idle="Send it back" busy="Sending" label={`Send it back: ${sum}`} />
      )}
      {pays && can.expire && !can.settle && (
        <ActionButton {...shared} variant={look('expire')} run={ask('expire')} idle="Return now" busy="Returning" label={`Return now: ${sum}`} />
      )}
      {approvable && (
        <ActionButton
          {...shared}
          variant={look('approve')}
          run={decide('approve')}
          waiting={waiting}
          idle="Approve refund"
          busy="Approving"
          label={`Approve refund: ${sum}`}
          confirm={{
            title: `Approve the refund of ${sum}?`,
            body: (
              <p>
                {u.refundTo
                  ? 'It goes to the customer account the exchange named, and can be sent straight away.'
                  : u.needsId
                    ? 'It goes to the sending address without a customer number. An exchange may not know whose it is. '
                    : 'It goes to the address that sent it.'}{' '}
                An approval cannot be taken back.
              </p>
            ),
          }}
        />
      )}
      {can.challenge && mine && (
        <ActionButton
          {...shared}
          variant="ghost"
          run={decide('challenge')}
          waiting={waiting}
          idle="Put on hold"
          busy="Holding"
          label={`Put on hold: refund of ${sum}`}
          confirm={{
            title: `Put the refund of ${sum} on hold?`,
            body: (
              <p>
                It waits until you approve it, or until the claim time of {duration(overview.expiry)} is over. A hold can
                delay a refund, never cancel it.
              </p>
            ),
          }}
        />
      )}
    </>
  )
}
