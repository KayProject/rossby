import { isFixtures } from '@/lib/env'
import * as fixtures from '@/lib/fixtures'
import { amount, answer, body, checkDemo, text } from '@/lib/http'
import * as service from '@/lib/service'

export const dynamic = 'force-dynamic'

export const GET = () => answer(() => ({ invoices: isFixtures() ? fixtures.invoices() : service.invoices() }))

export const POST = (req: Request) =>
  answer(async () => {
    checkDemo(req)
    const b = await body(req)
    const input = [text(b.token, 'The token', 12), amount(b.amount), text(b.note ?? '', 'The note', 140)] as const
    return isFixtures() ? fixtures.createInvoice(...input) : service.createInvoice(...input)
  })
