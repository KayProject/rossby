import { isFixtures } from '@/lib/env'
import * as fixtures from '@/lib/fixtures'
import { isShared } from '@/lib/guard'
import { answer } from '@/lib/http'
import * as service from '@/lib/service'

export const dynamic = 'force-dynamic'

export const GET = () => answer(() => (isFixtures() ? fixtures.overview(isShared()) : service.overview()))
