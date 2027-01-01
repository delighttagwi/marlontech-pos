import { totals } from './cart'
import type { Operation } from './offline'
import type { Customer, MoneyEntry, Payment, Product, ShopData, Supplier } from './types'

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

const STOCK_AND_SUPPLIERS: Operation['name'][] = ['save_product', 'adjust_stock', 'transfer_stock', 'save_supplier', 'record_purchase']

/** Shows unsent work as if it had been saved: stock goes down, sales and customers appear. */
export function withPending(data: ShopData, operations: Operation[], branchId: string): ShopData {
  if (operations.length === 0) return data
  const next = { ...data, products: [...data.products], suppliers: [...data.suppliers], purchases: [...data.purchases], customers: [...data.customers], stock: data.stock.map((s) => ({ ...s })), sales: [...data.sales], money: [...data.money] }
  const move = (branch_id: string, product_id: string, change: number) => {
    const row = next.stock.find((s) => s.branch_id === branch_id && s.product_id === product_id)
    if (row) row.quantity += change
    else next.stock.push({ branch_id, product_id, quantity: change })
  }
  const put = <T extends { id: string }>(list: T[], item: T) => {
    const index = list.findIndex((x) => x.id === item.id)
    if (index < 0) list.push(item)
    else list[index] = { ...list[index], ...item }
  }

  for (const operation of operations) {
    if (STOCK_AND_SUPPLIERS.includes(operation.name)) {
      if (!operation.error) applyStockWork(operation)
      continue
    }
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
    const sums = totals(sale.items.map((i) => ({ ...i, name: '', taxable: product(i.product_id)?.taxable ?? true })), sale.discount, sale)
    const usd = (p: Payment) => (p.currency === 'USD' ? p.amount : p.amount / sale.zig_rate)
    const paid = sale.payments.reduce((n, p) => n + usd(p), 0)
    for (const item of sale.items) move(branchId, item.product_id, -item.quantity)
    const costs = sale.items.map((i) => (product(i.product_id)?.cost_price ?? NaN) * i.quantity)
    const cost = costs.reduce((n, c) => n + c, 0)
    next.sales.unshift({
      ...sums, id: sale.id, branch_id: branchId, customer_id: sale.customer_id, vat_rate: sale.vat_rate,
      customer_name: next.customers.find((c) => c.id === sale.customer_id)?.name ?? 'Walk-in',
      credit: sums.total - paid > 0.02 ? Math.round((sums.total - paid) * 100) / 100 : 0,
      status: 'completed', refund_reason: '', review_note: '', cashier_name: 'You', created_at: operation.createdAt,
      sale_items: sale.items.map((i) => ({ ...i, product_name: product(i.product_id)?.name ?? '', total: i.quantity * i.unit_price })),
      sale_payments: sale.payments.map((p) => ({ ...p, amount_usd: usd(p) })), sale_costs: Number.isNaN(cost) ? null : { cost }, pending: true,
    })
  }
  return next

  function product(id: string) { return next.products.find((p) => p.id === id) }

  function applyStockWork({ name, payload, createdAt }: Operation) {
    const p = payload as Record<string, any>
    if (name === 'save_product') {
      const { opening_stock, branch_id, business_id: _, ...fields } = p
      const isNew = !product(p.id)
      put(next.products, fields as Product)
      if (isNew && opening_stock > 0) move(branch_id, p.id, opening_stock)
    } else if (name === 'adjust_stock') move(p.p_branch, p.p_product, p.p_change)
    else if (name === 'transfer_stock') {
      move(p.p_from, p.p_product, -p.p_quantity)
      move(p.p_to, p.p_product, p.p_quantity)
    } else if (name === 'save_supplier') {
      const { business_id: _, ...fields } = p
      put(next.suppliers, { balance: next.suppliers.find((s) => s.id === p.id)?.balance ?? 0, ...fields } as Supplier)
    } else if (name === 'record_purchase' && !next.purchases.some((x) => x.id === p.id)) {
      const items = p.items as { product_id: string; quantity: number; unit_cost: number }[]
      const total = items.reduce((n, i) => n + Math.round(i.quantity * i.unit_cost * 100) / 100, 0)
      const supplier = next.suppliers.find((s) => s.id === p.supplier_id)
      if (supplier) put(next.suppliers, { ...supplier, balance: supplier.balance + total - p.paid })
      for (const i of items) {
        move(p.branch_id, i.product_id, i.quantity)
        const bought = product(i.product_id)
        if (bought) put(next.products, { ...bought, cost_price: i.unit_cost })
      }
      if (p.branch_id === branchId) {
        next.purchases.unshift({
          id: p.id, branch_id: p.branch_id, supplier_id: p.supplier_id, supplier_name: supplier?.name ?? '', reference: p.reference, notes: p.notes,
          total, created_at: createdAt, purchase_items: items.map((i) => ({ ...i, product_name: product(i.product_id)?.name ?? '' })),
        })
      }
    }
  }
}
