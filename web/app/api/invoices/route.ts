import { isFixtures } from '@/lib/env'
import * as fixtures from '@/lib/fixtures'
import { isShared, spend } from '@/lib/guard'
import { amount, answer, body, checkOrigin, text } from '@/lib/http'
import * as service from '@/lib/service'

export const dynamic = 'force-dynamic'

export const GET = () => answer(() => ({ invoices: isFixtures() ? fixtures.invoices() : service.invoices() }))

export const POST = (req: Request) =>
  answer(async () => {
    checkOrigin(req)
    const b = await body(req)
    const input = [text(b.token, 'The token', 12), amount(b.amount), isShared() ? '' : text(b.note ?? '', 'The note', 140)] as const
    if (isFixtures()) return fixtures.createInvoice(...input)
    spend('invoice', req)
    return service.createInvoice(...input)
  })
