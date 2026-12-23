import { isFixtures } from '@/lib/env'
import * as fixtures from '@/lib/fixtures'
import { actionRequest, answer, body, checkDemo, oneOf } from '@/lib/http'
import * as service from '@/lib/service'

export const dynamic = 'force-dynamic'

export const POST = (req: Request) =>
  answer(async () => {
    checkDemo(req)
    const b = await body(req)
    oneOf(b.as, ['demo'] as const, 'The signer')
    const request = actionRequest(b)
    return isFixtures() ? fixtures.act(request) : service.act(request)
  })
