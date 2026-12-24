import { isFixtures } from '@/lib/env'
import * as fixtures from '@/lib/fixtures'
import { isShared, spend } from '@/lib/guard'
import { answer, body, checkOrigin, hex64, invoiceId } from '@/lib/http'
import * as service from '@/lib/service'

export const dynamic = 'force-dynamic'

export const POST = (req: Request, ctx: { params: Promise<{ id: string }> }) =>
  answer(async () => {
    checkOrigin(req)
    const id = invoiceId((await ctx.params).id)
    const key = isShared() ? hex64((await body(req)).key, 'The key for this invoice') : undefined
    spend('act', req)
    return isFixtures() ? fixtures.cancelInvoice(id) : service.cancelInvoice(id, key)
  })
