import { isFixtures } from '@/lib/env'
import * as fixtures from '@/lib/fixtures'
import { answer, invoiceId } from '@/lib/http'
import * as service from '@/lib/service'

export const dynamic = 'force-dynamic'

export const GET = (req: Request, ctx: { params: Promise<{ id: string }> }) =>
  answer(async () => {
    const id = invoiceId((await ctx.params).id)
    return isFixtures() ? fixtures.invoice(id) : service.invoiceSeenBy(req, service.invoice(id))
  })
