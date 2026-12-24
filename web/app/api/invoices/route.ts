import { isFixtures } from '@/lib/env'
import * as fixtures from '@/lib/fixtures'
import { isShared, own, spend } from '@/lib/guard'
import { amount, answer, body, checkDemo, text } from '@/lib/http'
import * as service from '@/lib/service'

export const dynamic = 'force-dynamic'

export const GET = (req: Request) =>
  answer(() => ({ invoices: isFixtures() ? fixtures.invoices() : service.invoices().map((i) => service.invoiceSeenBy(req, i)) }))

export const POST = (req: Request) =>
  answer(async () => {
    checkDemo(req)
    const b = await body(req)
    const input = [text(b.token, 'The token', 12), amount(b.amount), isShared() ? '' : text(b.note ?? '', 'The note', 140)] as const
    if (isFixtures()) return fixtures.createInvoice(...input)
    spend('invoice', req)
    const made = await service.createInvoice(...input)
    own(made.id, req)
    return service.invoiceSeenBy(req, made)
  })
