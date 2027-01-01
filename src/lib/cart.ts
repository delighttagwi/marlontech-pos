import type { Business, Currency, Payment } from './types'

export interface CartLine {
  product_id: string
  name: string
  quantity: number
  unit_price: number
  taxable: boolean
}

const cents = (value: number) => Math.round(value * 100)

/** Whole-number arithmetic, so 1.5 × 0.15 rounds here exactly as it does in the database. */
export const lineTotal = (quantity: number, price: number) =>
  Math.round((Math.round(quantity * 1000) * cents(price)) / 1000) / 100

/** Keep in step with record_sale() in the database, which has the final say. */
export function totals(lines: CartLine[], discount: number, business: Pick<Business, 'vat_rate' | 'vat_inclusive'>) {
  const sum = (rows: CartLine[]) => rows.reduce((n, l) => n + cents(lineTotal(l.quantity, l.unit_price)), 0)
  const subtotal = sum(lines)
  const taxable = sum(lines.filter((l) => l.taxable))
  const net = subtotal - cents(discount)
  const rate = cents(business.vat_rate)
  const vat = subtotal === 0 ? 0
    : Math.round((taxable * net * rate) / (subtotal * (business.vat_inclusive ? 10_000 + rate : 10_000)))
  const total = business.vat_inclusive ? net : net + vat
  return { subtotal: subtotal / 100, discount, vat: vat / 100, total: total / 100 }
}

export const toUsd = (amount: number, currency: Currency, rate: number) =>
  currency === 'USD' ? amount : rate > 0 ? cents(amount / rate) / 100 : 0
export const fromUsd = (usd: number, currency: Currency, rate: number) =>
  currency === 'USD' ? usd : cents(usd * rate) / 100

/** Works out change and credit from what the customer handed over. */
export function settle(total: number, tendered: Payment[], rate: number) {
  const payments = tendered.filter((p) => p.amount > 0).map((p) => ({ ...p }))
  const paid = payments.reduce((n, p) => n + cents(toUsd(p.amount, p.currency, rate)), 0)
  let owed = cents(total) - paid
  if (payments.some((p) => p.currency === 'ZiG') && Math.abs(owed) <= 2) owed = 0 // rounding between currencies
  if (owed >= 0) return { payments, credit: owed / 100, change: null }

  // Change comes out of a cash payment, in the currency that was handed over.
  const cash = payments.findLast((p) => p.method === 'cash' && cents(toUsd(p.amount, p.currency, rate)) >= -owed)
  if (!cash) throw new Error('The payments add up to more than the total.')
  const change = { currency: cash.currency, amount: fromUsd(-owed / 100, cash.currency, rate) }
  cash.amount = cents(cash.amount - change.amount) / 100
  return { payments: payments.filter((p) => p.amount > 0), credit: 0, change }
}
