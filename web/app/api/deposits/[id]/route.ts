import { isFixtures } from '@/lib/env'
import * as fixtures from '@/lib/fixtures'
import { answer, hex64 } from '@/lib/http'
import * as service from '@/lib/service'

export const dynamic = 'force-dynamic'

export const GET = (req: Request, ctx: { params: Promise<{ id: string }> }) =>
  answer(async () => {
    const id = hex64((await ctx.params).id, 'The payment number or transaction')
    return { deposits: isFixtures() ? fixtures.depositsBy(id) : service.depositsBy(id).map((d) => service.seenBy(req, d)) }
  })
