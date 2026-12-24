import { isFixtures } from '@/lib/env'
import { ApiError } from '@/lib/errors'
import * as fixtures from '@/lib/fixtures'
import { answer, oneOf } from '@/lib/http'
import * as service from '@/lib/service'

export const dynamic = 'force-dynamic'

export const GET = (req: Request) =>
  answer(() => {
    const query = new URL(req.url).searchParams
    // One account's payments that still wait for it.
    const sender = query.get('sender')
    if (sender !== null) {
      if (!/^[GC][A-Z2-7]{55}$/.test(sender)) throw new ApiError(400, 'The sender must be a Stellar address.')
      return { deposits: isFixtures() ? fixtures.deposits('unclaimed').filter((d) => d.sender === sender) : service.depositsFrom(sender).map((d) => service.seenBy(req, d)) }
    }
    const view = oneOf(query.get('view') ?? 'all', ['unclaimed', 'all'] as const, 'The view')
    return { deposits: isFixtures() ? fixtures.deposits(view) : service.deposits(view).map((d) => service.seenBy(req, d)) }
  })
