import { isFixtures } from '@/lib/env'
import * as fixtures from '@/lib/fixtures'
import { isShared } from '@/lib/guard'
import { accountIn, answer } from '@/lib/http'
import * as service from '@/lib/service'

export const dynamic = 'force-dynamic'

export const GET = (req: Request) =>
  answer(() => {
    const wallet = accountIn(req, 'wallet')
    return isFixtures() ? fixtures.overview(isShared(), wallet) : service.overview(wallet)
  })
