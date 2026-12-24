import { isFixtures } from '@/lib/env'
import * as fixtures from '@/lib/fixtures'
import { spend } from '@/lib/guard'
import { actionRequest, answer, body, checkDemo, oneOf } from '@/lib/http'
import * as service from '@/lib/service'

export const dynamic = 'force-dynamic'

export const POST = (req: Request) =>
  answer(async () => {
    checkDemo(req)
    const b = await body(req)
    oneOf(b.as, ['demo'] as const, 'The signer')
    const request = actionRequest(b)
    if (isFixtures()) return fixtures.act(request)
    service.checkOwn(request, req)
    spend('act', req)
    return service.act(request)
  })
