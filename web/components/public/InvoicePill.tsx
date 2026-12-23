import type { InvoiceStatus } from '@/lib/types'
import s from './public.module.css'

const words: Record<InvoiceStatus, string> = {
  open: 'Open', part_paid: 'Part paid', paid: 'Paid', overpaid: 'Overpaid', cancelled: 'Cancelled',
}

export function InvoicePill({ status }: { status: InvoiceStatus }) {
  return <span className={s.status} data-status={status}>{words[status]}</span>
}
