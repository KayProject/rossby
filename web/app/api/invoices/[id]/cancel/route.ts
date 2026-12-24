import { isFixtures } from '@/lib/env'
import * as fixtures from '@/lib/fixtures'
import { ApiError } from '@/lib/errors'
import { mayUse, spend } from '@/lib/guard'
import { answer, checkDemo, invoiceId } from '@/lib/http'
import * as service from '@/lib/service'

export const dynamic = 'force-dynamic'

export const POST = (req: Request, ctx: { params: Promise<{ id: string }> }) =>
  answer(async () => {
    checkDemo(req)
    const id = invoiceId((await ctx.params).id)
    if (!mayUse(id, req, false)) throw new ApiError(403, 'Only the browser that created this invoice can cancel it.')
    spend('act', req)
    return isFixtures() ? fixtures.cancelInvoice(id) : service.cancelInvoice(id)
  })
