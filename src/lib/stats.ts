import { isoDate } from './format'
import { METHODS, type MoneyEntry, type Product, type Sale, type StockRow } from './types'

const round = (value: number) => Math.round(value * 100) / 100
const sum = <T>(rows: T[], pick: (row: T) => number) => round(rows.reduce((total, row) => total + pick(row), 0))

/** Groups rows by a label and adds up amounts, largest first. */
function group<T>(rows: T[], label: (row: T) => string, amount: (row: T) => number) {
  const result = new Map<string, { label: string; count: number; amount: number }>()
  for (const row of rows) {
    const entry = result.get(label(row)) ?? { label: label(row), count: 0, amount: 0 }
    entry.count++
    entry.amount = round(entry.amount + amount(row))
    result.set(entry.label, entry)
  }
  return [...result.values()].sort((a, b) => b.amount - a.amount)
}

/** A refunded sale counts as if it never happened. */
export const counted = (sales: Sale[]) => sales.filter((s) => s.status !== 'refunded')

/** Gross profit = sales without VAT - cost of the goods sold. Net profit also takes off expenses. */
export function financials(allSales: Sale[], money: MoneyEntry[]) {
  const sales = counted(allSales)
  const total = sum(sales, (s) => s.total)
  const vat = sum(sales, (s) => s.vat)
  const revenue = round(total - vat)
  const cost = sum(sales, (s) => s.sale_costs?.cost ?? 0)
  const expenses = sum(money.filter((m) => m.kind === 'expense'), (m) => m.amount_usd)
  const grossProfit = round(revenue - cost)
  const netProfit = round(grossProfit - expenses)
  return {
    transactions: sales.length, total, vat, revenue, cost, grossProfit, expenses, netProfit,
    discounts: sum(sales, (s) => s.discount), credit: sum(sales, (s) => s.credit),
    refunds: sum(allSales.filter((s) => s.status === 'refunded'), (s) => s.total),
    margin: revenue > 0 ? (netProfit / revenue) * 100 : 0,
  }
}

export const byMethod = (sales: Sale[]) =>
  group(counted(sales).flatMap((s) => s.sale_payments), (p) => `${METHODS[p.method]} (${p.currency})`, (p) => p.amount_usd)
export const byCashier = (sales: Sale[]) => group(counted(sales), (s) => s.cashier_name || 'Unknown', (s) => s.total)
export const byBranch = (sales: Sale[], name: (id: string) => string) => group(counted(sales), (s) => name(s.branch_id), (s) => s.total)
export const byExpense = (money: MoneyEntry[]) =>
  group(money.filter((m) => m.kind === 'expense'), (m) => m.category || 'Other', (m) => m.amount_usd)

/** Every product with what it sold, best seller first. Products with no sales are the slowest movers. */
export function productRanks(products: Product[], sales: Sale[]) {
  const ranks = new Map(products.map((p) => [p.id, { id: p.id, name: p.name, units: 0, revenue: 0 }]))
  for (const item of counted(sales).flatMap((s) => s.sale_items)) {
    const rank = ranks.get(item.product_id) ?? { id: item.product_id, name: item.product_name, units: 0, revenue: 0 }
    rank.units = Math.round((rank.units + item.quantity) * 1000) / 1000
    rank.revenue = round(rank.revenue + item.total)
    ranks.set(item.product_id, rank)
  }
  return [...ranks.values()].sort((a, b) => b.revenue - a.revenue || a.name.localeCompare(b.name))
}

/** One entry per day, or per month for long periods, including those without sales. */
export function salesOverTime(sales: Sale[], from: string, to: string) {
  const start = new Date(`${from}T12:00:00`)
  const end = new Date(`${to}T12:00:00`)
  const monthly = end.getTime() - start.getTime() > 62 * 86_400_000
  const key = (date: Date) => isoDate(date).slice(0, monthly ? 7 : 10)
  const buckets = new Map<string, number>()
  if (monthly) start.setDate(1)
  while (key(start) <= key(end)) {
    buckets.set(key(start), 0)
    if (monthly) start.setMonth(start.getMonth() + 1)
    else start.setDate(start.getDate() + 1)
  }
  for (const sale of counted(sales)) {
    const k = key(new Date(sale.created_at))
    buckets.set(k, round((buckets.get(k) ?? 0) + sale.total))
  }
  return [...buckets].map(([label, amount]) => ({ label, amount }))
}

export const stockOf = (stock: StockRow[], productId: string, branchIds: string[]) =>
  stock.reduce((n, s) => (s.product_id === productId && branchIds.includes(s.branch_id) ? n + s.quantity : n), 0)
