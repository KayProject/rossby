import { isFixtures } from '@/lib/env'
import * as fixtures from '@/lib/fixtures'
import { spend } from '@/lib/guard'
import { amount, answer, body, checkOrigin, numericId, text } from '@/lib/http'
import * as service from '@/lib/service'

export const dynamic = 'force-dynamic'

export const POST = (req: Request) =>
  answer(async () => {
    checkOrigin(req)
    const b = await body(req)
    const input = [text(b.account, 'The account', 56), text(b.token, 'The token', 12), amount(b.amount), b.number === undefined ? null : numericId(b.number, 'The number')] as const
    spend('wallet', req)
    return isFixtures() ? fixtures.xdr() : service.buildPayment(...input)
  })
