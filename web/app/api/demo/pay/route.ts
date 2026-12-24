import { isFixtures } from '@/lib/env'
import * as fixtures from '@/lib/fixtures'
import { own, spend } from '@/lib/guard'
import { PAY_KINDS, amount, answer, body, checkDemo, invoiceId, oneOf } from '@/lib/http'
import * as service from '@/lib/service'

export const dynamic = 'force-dynamic'

export const POST = (req: Request) =>
  answer(async () => {
    checkDemo(req)
    const b = await body(req)
    const kind = oneOf(b.kind, PAY_KINDS, 'The kind of payment')
    const value = b.amount === undefined ? undefined : amount(b.amount)
    const invoice = kind === 'invoice' ? invoiceId(b.invoice) : undefined
    if (isFixtures()) return fixtures.hash()
    spend('pay', req)
    const sent = await service.pay(kind, value, invoice)
    own(sent.hash, req)
    return sent
  })
