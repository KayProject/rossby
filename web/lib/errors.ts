// An error whose message is safe to show, with the HTTP status that carries it.
export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export const CONTRACT_ERRORS: Record<number, [name: string, words: string]> = {
  1: ['TokenNotAccepted', 'This token is not accepted here.'],
  2: ['InvalidAmount', 'The amount must be more than zero.'],
  3: ['AlreadyReceipted', 'This payment already has a receipt.'],
  4: ['NotBacked', 'The contract does not hold enough unrecorded money for this payment.'],
  5: ['ReceiptNotFound', 'This payment has no receipt yet.'],
  6: ['AlreadySwept', 'This payment has already moved to the treasury.'],
  7: ['Paused', 'The contract is paused.'],
  8: ['InvalidCustomer', 'The customer number must be more than zero.'],
  9: ['AlreadyParked', 'This payment is already set aside.'],
  10: ['InvalidConfig', 'The contract settings are not valid.'],
  11: ['InvalidInvoice', 'That is not an invoice number.'],
  12: ['InvoiceExists', 'An invoice with this number already exists.'],
  13: ['InvoiceNotFound', 'There is no invoice with this number.'],
  14: ['InvoiceClosed', 'This invoice is already paid or cancelled.'],
  15: ['WrongToken', 'This invoice is for a different token.'],
  16: ['InvoiceHasPayments', 'This invoice has payments, so it cannot be cancelled.'],
  17: ['UnclaimedNotFound', 'This payment isn’t waiting to be claimed.'],
  18: ['NotParked', 'This payment has already been claimed.'],
  19: ['NotClaimed', 'This payment has not been claimed yet.'],
  20: ['AlreadyRefunded', 'This payment has already been refunded.'],
  21: ['NeedsCustomerId', 'This payment came from an exchange. The exchange has to add the customer number first.'],
  22: ['CustodianNotFound', 'The sending account has not registered a key for this.'],
  23: ['WrongAccount', 'The refund must go to the account that sent the payment.'],
  24: ['MissingId', 'The refund address needs a customer number.'],
  25: ['WindowClosed', 'The time to challenge this claim has passed.'],
  26: ['TooEarly', 'This step isn’t available yet. Check the waiting time and try again.'],
  27: ['NeedsApproval', 'This refund needs approval first.'],
  28: ['NoCreditRequest', 'Nobody has asked to credit this payment.'],
  29: ['CreditMismatch', 'The sender has changed the number to credit.'],
  30: ['Expired', 'The time to credit this payment has passed.'],
  31: ['AlreadyCredited', 'This payment has already been credited.'],
}

// The contract refused a call.
export class ContractError extends Error {
  code: number
  constructor(code: number) {
    super(CONTRACT_ERRORS[code]?.[1] ?? `The contract refused this step (error ${code}).`)
    this.code = code
  }
  get name() {
    return CONTRACT_ERRORS[this.code]?.[0] ?? 'ContractError'
  }
}

// The network refused or failed a call for a reason that is safe to show.
export class ChainError extends Error {}

const SECRET = /\bS[A-Z2-7]{55}\b/g
export const redact = (text: string) => text.replace(SECRET, '[hidden]')

// One plain sentence for a screen. Anything unexpected becomes a general sentence.
export function plain(e: unknown): string {
  if (e instanceof ContractError || e instanceof ChainError || e instanceof ApiError) return redact(e.message)
  return 'The Stellar network did not answer. This will be tried again.'
}
