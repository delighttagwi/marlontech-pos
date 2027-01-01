import { createCipheriv, createDecipheriv } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { money } from '../src/lib/format'
import { buildReport, csvText, toCsv, toPdf } from '../src/lib/report'
import { expensesIn, financials, productHighlights } from '../src/lib/stats'
import { subscriptionState } from '../src/lib/subscription'
import type { ShopData } from '../src/lib/types'
import { decrypt, encrypt, toPaymentStatus } from '../supabase/functions/_shared/pesepay.ts'

const product = (id: string, name: string, stock: number) =>
  ({ id, name, category: '', cost_price: 5, selling_price: 25, stock_quantity: stock, image_path: null })
const sale = (product_id: string, product_name: string, quantity: number, unit_price: number, created_at: string) =>
  ({ id: crypto.randomUUID(), product_id, product_name, quantity, unit_price, total_price: quantity * unit_price, customer_name: 'Walk-in', created_at })

// The figures in the Android app's own statistics screenshot.
const data: ShopData = {
  products: [product('cap', 'Cap', 9), product('shoe', 'Shoe', 2)],
  batches: [{ id: 'b1', batch_name: 'Main', batch_code: 'BATCH-1', supplier_name: '', notes: '', created_at: '2026-11-01T08:00:00' }],
  sales: [sale('cap', 'Cap', 20, 25, '2026-11-01T15:48:00'), sale('cap', 'Old cap name', 1, 25, '2026-11-03T23:59:00')],
  purchaseOrders: [{ id: 'po', batch_id: 'b1', product_id: 'cap', product_name: 'Cap', quantity: 20, unit_cost: 5, total_cost: 100, created_at: '2026-11-01T09:00:00' }],
  expenses: [
    { id: 'e1', category: 'Daily Expenses', title: 'Lunch, drinks', amount: 1, created_at: '2026-11-02T10:00:00' },
    { id: 'e2', category: 'Monthly Expenses', title: '=HYPERLINK("x")', amount: 20, created_at: '2026-11-02T11:00:00' },
  ],
  subscription: null,
}

describe('statistics', () => {
  it('matches the Android app', () => {
    const f = financials(data.sales, data.purchaseOrders, data.expenses)
    expect(f).toMatchObject({ revenue: 525, totalExpenses: 121, netProfit: 404 })
    expect(f.margin.toFixed(1)).toBe('77.0')
    expect(expensesIn(data.expenses, 'Monthly Expenses')).toBe(20)
  })
  it('ranks products, keeping a renamed product together', () => {
    const h = productHighlights(data.products, data.sales)
    expect(h.topByRevenue).toMatchObject({ name: 'Cap', revenue: 525, units: 21 })
    expect(h.lowestStock?.name).toBe('Shoe')
  })
  it('copes with an empty shop', () => {
    expect(financials([], [], []).margin).toBe(0)
    expect(productHighlights([], [])).toEqual({ topByRevenue: null, topByUnits: null, lowestStock: null })
  })
  it('formats losses', () => expect(money(-1234.5)).toBe('-$1,234.50'))
})

describe('reports', () => {
  it('includes the whole of the first and last day', () => {
    expect(buildReport(data, 'a@b.c', '2026-11-01', '2026-11-03').rows).toHaveLength(5)
    expect(buildReport(data, 'a@b.c', '2026-11-02', '2026-11-02').totals).toMatchObject({ revenue: 0, netProfit: -21 })
  })
  it('writes safe CSV', () => {
    const csv = toCsv(buildReport(data, 'a@b.c', '2026-11-01', '2026-11-03'))
    expect(csv).toContain('"Lunch, drinks"')
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`)
    expect(csv).toContain('TOTALS,5 records,,,525.00,121.00')
    expect(csvText('Cap')).toBe('Cap')
  })
  it('writes a PDF', async () => {
    const pdf = await toPdf(buildReport(data, 'a@b.c', '2026-11-01', '2026-11-03'))
    expect((await pdf.text()).slice(0, 5)).toBe('%PDF-')
  })
})

describe('subscription', () => {
  const now = new Date('2027-01-10T00:00:00Z')
  it('moves from trial to expired to Pro', () => {
    const trial = { trial_end: '2027-01-11T12:00:00Z', plan_type: 'FREE', plan_expiry: null } as const
    expect(subscriptionState(trial, now)).toMatchObject({ plan: 'TRIAL', summary: 'Free trial (2 days left)' })
    expect(subscriptionState({ ...trial, trial_end: '2027-01-09T00:00:00Z' }, now).active).toBe(false)
    expect(subscriptionState({ ...trial, plan_type: 'PRO', plan_expiry: '2027-01-11T00:00:00Z' }, now).plan).toBe('PRO')
    expect(subscriptionState(null, now).active).toBe(false)
  })
})

describe('Pesepay', () => {
  const key = '0123456789abcdef0123456789abcdef'
  it("uses Pesepay's AES-256-CBC format", async () => {
    const text = '{"amount":3,"note":"é"}'
    const decipher = createDecipheriv('aes-256-cbc', key, key.slice(0, 16))
    expect(decipher.update(await encrypt(text, key), 'base64', 'utf8') + decipher.final('utf8')).toBe(text)
    const cipher = createCipheriv('aes-256-cbc', key, key.slice(0, 16))
    expect(await decrypt(cipher.update(text, 'utf8', 'base64') + cipher.final('base64'), key)).toBe(text)
  })
  it('treats only SUCCESS as paid', () => {
    expect(toPaymentStatus('SUCCESS')).toBe('paid')
    for (const s of ['PENDING', 'PARTIALLY_PAID', undefined, '200', 'success']) expect(toPaymentStatus(s)).toBe('pending')
    expect(toPaymentStatus('CANCELLED')).toBe('failed')
  })
})
