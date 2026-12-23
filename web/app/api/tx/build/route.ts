import { isFixtures } from '@/lib/env'
import * as fixtures from '@/lib/fixtures'
import { actionRequest, answer, body, checkOrigin, text } from '@/lib/http'
import * as service from '@/lib/service'

export const dynamic = 'force-dynamic'

export const POST = (req: Request) =>
  answer(async () => {
    checkOrigin(req)
    const b = await body(req)
    const request = actionRequest(b)
    const account = text(b.account, 'The account', 56)
    return isFixtures() ? fixtures.xdr() : service.build(request, account)
  })
