import { isFixtures } from '@/lib/env'
import * as fixtures from '@/lib/fixtures'
import { isShared, spend } from '@/lib/guard'
import { accountIn, amount, answer, body, checkOrigin, text } from '@/lib/http'
import * as service from '@/lib/service'

export const dynamic = 'force-dynamic'

// The invoices one account made. A shared site lists none without an account.
export const GET = (req: Request) =>
  answer(() => {
    const wallet = accountIn(req, 'wallet')
    return { invoices: isFixtures() ? fixtures.invoices() : service.invoices(wallet) }
  })

export const POST = (req: Request) =>
  answer(async () => {
    checkOrigin(req)
    const b = await body(req)
    const input = [text(b.token, 'The token', 12), amount(b.amount), isShared() ? '' : text(b.note ?? '', 'The note', 140)] as const
    if (isFixtures()) return fixtures.createInvoice(...input)
    spend('invoice', req)
    return service.createInvoice(...input, b.wallet === undefined ? null : text(b.wallet, 'The wallet', 56))
  })
