import { isFixtures } from '@/lib/env'
import * as fixtures from '@/lib/fixtures'
import { answer, oneOf } from '@/lib/http'
import * as service from '@/lib/service'

export const dynamic = 'force-dynamic'

export const GET = (req: Request) =>
  answer(() => {
    const view = oneOf(new URL(req.url).searchParams.get('view') ?? 'all', ['unclaimed', 'all'] as const, 'The view')
    return { deposits: isFixtures() ? fixtures.deposits(view) : service.deposits(view) }
  })
