import type { Expense, ExpenseCategory, Product, PurchaseOrder, Sale } from './types'

const sum = <T>(rows: T[], pick: (row: T) => number) =>
  Math.round(rows.reduce((total, row) => total + pick(row), 0) * 100) / 100

/** Profit as the Android app defines it: sales minus stock purchases minus expenses. */
export function financials(sales: Sale[], purchaseOrders: PurchaseOrder[], expenses: Expense[]) {
  const revenue = sum(sales, (s) => s.total_price)
  const stockCosts = sum(purchaseOrders, (p) => p.total_cost)
  const operatingExpenses = sum(expenses, (e) => e.amount)
  const totalExpenses = Math.round((stockCosts + operatingExpenses) * 100) / 100
  const netProfit = Math.round((revenue - totalExpenses) * 100) / 100
  const margin = revenue > 0 ? (netProfit / revenue) * 100 : 0
  return { revenue, stockCosts, operatingExpenses, totalExpenses, netProfit, margin }
}

export const expensesIn = (expenses: Expense[], category: ExpenseCategory) =>
  sum(expenses.filter((e) => e.category === category), (e) => e.amount)

export interface ProductRank {
  productId: string
  name: string
  revenue: number
  units: number
}

/** Groups by product id, so renaming a product does not split its history. */
export function productHighlights(products: Product[], sales: Sale[]) {
  const names = new Map(products.map((p) => [p.id, p.name]))
  const ranks = new Map<string, ProductRank>()
  for (const sale of sales) {
    const rank = ranks.get(sale.product_id) ?? {
      productId: sale.product_id, name: names.get(sale.product_id) ?? sale.product_name, revenue: 0, units: 0,
    }
    rank.revenue += sale.total_price
    rank.units += sale.quantity
    ranks.set(sale.product_id, rank)
  }
  const best = (key: 'revenue' | 'units') =>
    [...ranks.values()].reduce<ProductRank | null>((top, r) => (r[key] > (top?.[key] ?? 0) ? r : top), null)
  const lowestStock = products.reduce<Product | null>(
    (low, p) => (!low || p.stock_quantity < low.stock_quantity ? p : low), null)
  return { topByRevenue: best('revenue'), topByUnits: best('units'), lowestStock }
}
