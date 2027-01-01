import { APP_NAME } from '../config'
import { cash, dateTime, money, quantity, receiptNumber } from './format'
import { METHODS, type Branch, type Business, type Sale } from './types'

/** The receipt as text, for WhatsApp, SMS or email. */
export function receiptText(sale: Sale, business: Business, branch: Branch) {
  return [
    business.name, branch.name, branch.address || business.address, branch.phone || business.phone, '',
    `Receipt ${receiptNumber(sale.id)}`, dateTime(sale.created_at), `Served by ${sale.cashier_name}`, '',
    ...sale.sale_items.map((i) => `${quantity(i.quantity)} x ${i.product_name} @ ${money(i.unit_price)} = ${money(i.total)}`), '',
    sale.discount > 0 && `Discount: -${money(sale.discount)}`,
    sale.vat > 0 && `VAT ${sale.vat_rate}%: ${money(sale.vat)}`,
    `TOTAL: ${money(sale.total)}`,
    ...sale.sale_payments.map((p) => `${METHODS[p.method]}: ${cash(p.amount, p.currency)}`),
    sale.credit > 0 && `On account: ${money(sale.credit)}`, '',
    business.receipt_footer, `Powered by ${APP_NAME}`,
  ].filter((line) => line !== false).join('\n').replace(/\n{3,}/g, '\n\n')
}
