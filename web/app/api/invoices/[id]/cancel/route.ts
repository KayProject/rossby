import { isFixtures } from '@/lib/env'
import * as fixtures from '@/lib/fixtures'
import { answer, checkDemo, invoiceId } from '@/lib/http'
import * as service from '@/lib/service'

export const dynamic = 'force-dynamic'

export const POST = (req: Request, ctx: { params: Promise<{ id: string }> }) =>
  answer(async () => {
    checkDemo(req)
    const id = invoiceId((await ctx.params).id)
    return isFixtures() ? fixtures.cancelInvoice(id) : service.cancelInvoice(id)
  })
