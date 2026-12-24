import { isFixtures } from '@/lib/env'
import * as fixtures from '@/lib/fixtures'
import { accountIn, answer, oneOf } from '@/lib/http'
import * as service from '@/lib/service'

export const dynamic = 'force-dynamic'

// The payments one account sent. A shared site lists none without an account.
export const GET = (req: Request) =>
  answer(() => {
    const sender = accountIn(req, 'sender')
    const view = oneOf(new URL(req.url).searchParams.get('view') ?? 'all', ['unclaimed', 'all'] as const, 'The view')
    return { deposits: isFixtures() ? fixtures.deposits(view, sender) : service.deposits(view, sender) }
  })
