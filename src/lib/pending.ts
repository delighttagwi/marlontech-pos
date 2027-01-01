import { totals } from './cart'
import type { Operation } from './offline'
import type { Customer, MoneyEntry, Payment, ShopData } from './types'

export interface SalePayload {
  id: string
  branch_id: string
  customer_id: string | null
  discount: number
  items: { product_id: string; quantity: number; unit_price: number }[]
  payments: Payment[]
  // The till's view when it sold, used if the sale reaches the server later.
  zig_rate: number
  vat_rate: number
  vat_inclusive: boolean
}

/** Shows unsent work as if it had been saved: stock goes down, sales and customers appear. */
export function withPending(data: ShopData, operations: Operation[], branchId: string): ShopData {
  if (operations.length === 0) return data
  const next = { ...data, customers: [...data.customers], stock: data.stock.map((s) => ({ ...s })), sales: [...data.sales], money: [...data.money] }

  for (const operation of operations) {
    if (operation.name === 'save_customer') {
      const customer = operation.payload as unknown as Customer
      if (!next.customers.some((c) => c.id === customer.id)) next.customers.push({ ...customer, credit_limit: 0, balance: 0, points: 0 })
      continue
    }
    if (operation.branchId !== branchId) continue

    if (operation.name === 'record_money') {
      const entry = operation.payload as unknown as MoneyEntry
      if (next.money.some((m) => m.id === entry.id)) continue
      next.money.unshift({
        ...entry, direction: entry.kind === 'cash_in' || entry.kind === 'customer_payment' ? 1 : -1,
        amount_usd: entry.amount, user_name: '', created_at: operation.createdAt, pending: true,
      })
      continue
    }

    const sale = operation.payload as unknown as SalePayload
    if (next.sales.some((s) => s.id === sale.id)) continue
    const product = (id: string) => data.products.find((p) => p.id === id)
    const sums = totals(sale.items.map((i) => ({ ...i, name: '', taxable: product(i.product_id)?.taxable ?? true })), sale.discount, sale)
    const usd = (p: Payment) => (p.currency === 'USD' ? p.amount : p.amount / sale.zig_rate)
    const paid = sale.payments.reduce((n, p) => n + usd(p), 0)
    for (const item of sale.items) {
      const row = next.stock.find((s) => s.product_id === item.product_id && s.branch_id === branchId)
      if (row) row.quantity -= item.quantity
    }
    next.sales.unshift({
      ...sums, id: sale.id, branch_id: branchId, customer_id: sale.customer_id, vat_rate: sale.vat_rate,
      customer_name: next.customers.find((c) => c.id === sale.customer_id)?.name ?? 'Walk-in',
      credit: sums.total - paid > 0.02 ? Math.round((sums.total - paid) * 100) / 100 : 0,
      status: 'completed', refund_reason: '', review_note: '', cashier_name: 'You', created_at: operation.createdAt,
      sale_items: sale.items.map((i) => ({ ...i, product_name: product(i.product_id)?.name ?? '', total: i.quantity * i.unit_price })),
      sale_payments: sale.payments.map((p) => ({ ...p, amount_usd: usd(p) })), sale_costs: null, pending: true,
    })
  }
  return next
}
