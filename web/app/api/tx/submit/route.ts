import { isFixtures } from '@/lib/env'
import * as fixtures from '@/lib/fixtures'
import { spend } from '@/lib/guard'
import { answer, body, checkOrigin, text } from '@/lib/http'
import * as service from '@/lib/service'

export const dynamic = 'force-dynamic'

export const POST = (req: Request) =>
  answer(async () => {
    checkOrigin(req)
    const xdr = text((await body(req)).xdr, 'The transaction', 50_000)
    spend('wallet', req)
    return isFixtures() ? fixtures.hash() : service.submit(xdr, req)
  })
