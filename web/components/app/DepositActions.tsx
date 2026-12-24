'use client'

import type { Deposit, Overview } from '@/lib/types'
import { ActionButton } from './ActionButton'
import { duration, formatAmount } from './format'

// The operator's choices for one unclaimed payment, taken from what the contract allows now.
export function DepositActions({ deposit, overview, onDone }: { deposit: Deposit; overview: Overview; onDone: () => void }) {
  const can = deposit.unclaimed?.can
  if (!can || !overview.demo) return null
  const u = deposit.unclaimed!
  const sum = `${formatAmount(deposit.amount)} ${deposit.token}`
  const shared = { onDone }
  // A pause stops payouts; hold and approve stay available.
  const pays = !overview.paused
  // Whether nothing can be sent back until someone approves it.
  const needed = u.needsApproval || deposit.state === 'challenged' || (u.needsId && !u.refundTo)
  // Before a claim, approval only matters for an exchange payment with no customer named.
  const approvable = !deposit.locked && can.approve && (deposit.state !== 'parked' || (u.needsId && !u.refundTo))
  // The one move most likely to be wanted is solid, the rest are quiet.
  const main = pays && can.settle ? 'settle' : pays && can.expire ? 'expire' : approvable && needed ? 'approve' : null
  const look = (name: string) => (main === name ? 'solid' : 'ghost')
  return (
    <>
      {pays && can.settle && (
        <ActionButton {...shared} variant={look('settle')} request={{ action: 'settle', deposit: deposit.id }} idle="Send it back" busy="Sending" label={`Send it back: ${sum}`} />
      )}
      {pays && can.expire && !can.settle && (
        <ActionButton {...shared} variant={look('expire')} request={{ action: 'expire', deposit: deposit.id }} idle="Return now" busy="Returning" label={`Return now: ${sum}`} />
      )}
      {approvable && (
        <ActionButton
          {...shared}
          variant={look('approve')}
          request={{ action: 'approve', deposit: deposit.id }}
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
      {can.challenge && !deposit.locked && (
        <ActionButton
          {...shared}
          variant="ghost"
          request={{ action: 'challenge', deposit: deposit.id }}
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
