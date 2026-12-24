import { isFixtures } from '@/lib/env'
import * as fixtures from '@/lib/fixtures'
import { spend } from '@/lib/guard'
import { actionRequest, answer, body, checkOrigin } from '@/lib/http'
import * as service from '@/lib/service'

export const dynamic = 'force-dynamic'

export const POST = (req: Request) =>
  answer(async () => {
    checkOrigin(req)
    const request = actionRequest(await body(req))
    if (isFixtures()) return fixtures.act(request)
    service.checkOperator(request)
    spend('act', req)
    return service.act(request)
  })
