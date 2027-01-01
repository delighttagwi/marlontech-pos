import { createCipheriv, createDecipheriv } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { can, licenceState } from '../src/lib/access'
import { lineTotal, settle, totals } from '../src/lib/cart'
import { money } from '../src/lib/format'
import { parseProducts } from '../src/lib/importProducts'
import type { Operation } from '../src/lib/offline'
import { withPending } from '../src/lib/pending'
import { buildReport, excelSheets, toPdf } from '../src/lib/report'
import { byMethod, financials, productRanks, salesOverTime } from '../src/lib/stats'
import type { Branch, MoneyEntry, Product, Sale, ShopData } from '../src/lib/types'
import { checkPayment, decrypt, encrypt, initiatePayment, toPaymentStatus } from '../supabase/functions/_shared/pesepay.ts'

const product = (id: string, name: string): Product =>
  ({ id, name, code: '', barcode: '', category: '', selling_price: 25, cost_price: 5, taxable: true, low_stock: 5, image_path: null })
const sale = (id: string, quantity: number, created_at: string, changes: Partial<Sale> = {}): Sale => ({
  id, branch_id: 'b1', customer_id: null, customer_name: 'Walk-in', subtotal: quantity * 25, discount: 0, vat: 0, vat_rate: 0, total: quantity * 25,
  credit: 0, status: 'completed', refund_reason: '', review_note: '', cashier_name: 'Rudo', created_at,
  sale_items: [{ product_id: 'cap', product_name: 'Cap', quantity, unit_price: 25, total: quantity * 25 }],
  sale_payments: [{ method: 'cash', currency: 'USD', amount: quantity * 25, amount_usd: quantity * 25 }], sale_costs: { cost: quantity * 5 }, ...changes,
})
const expense = { id: 'e', branch_id: 'b1', kind: 'expense', category: 'Rent', amount_usd: 20, created_at: '2026-11-02T10:00:00' } as MoneyEntry
const sales = [sale('s1', 2, '2026-11-01T15:48:00'), sale('s2', 1, '2026-11-03T23:59:00'), sale('s3', 4, '2026-11-02T09:00:00', { status: 'refunded' })]
const shop: ShopData = {
  products: [product('cap', 'Cap'), product('shoe', 'Shoe')], customers: [], suppliers: [], stock: [{ branch_id: 'b1', product_id: 'cap', quantity: 9 }],
  sales, money: [expense], purchases: [], shifts: [],
}

describe('till', () => {
  const line = (quantity: number, unit_price: number, taxable = true) => ({ product_id: '', name: '', quantity, unit_price, taxable })
  it('rounds half a cent up, as the database does', () => {
    expect(lineTotal(1.5, 0.15)).toBe(0.23)
    expect(lineTotal(3, 0.1)).toBe(0.3)
  })
  it('handles VAT both ways, and products without VAT', () => {
    expect(totals([line(1, 115)], 0, { vat_rate: 15, vat_inclusive: true })).toMatchObject({ vat: 15, total: 115 })
    expect(totals([line(1, 100), line(1, 50, false)], 15, { vat_rate: 15, vat_inclusive: false })).toMatchObject({ subtotal: 150, vat: 13.5, total: 148.5 })
  })
  it('works out change and credit', () => {
    const pay = (amount: number, method = 'cash', currency = 'USD') => ({ amount, method, currency }) as never
    expect(settle(12.5, [pay(20)], 0)).toMatchObject({ credit: 0, change: { currency: 'USD', amount: 7.5 }, payments: [{ amount: 12.5 }] })
    expect(settle(10, [pay(300, 'cash', 'ZiG')], 25)).toMatchObject({ credit: 0, change: { currency: 'ZiG', amount: 50 }, payments: [{ amount: 250 }] })
    expect(settle(10, [pay(4)], 0)).toMatchObject({ credit: 6, change: null })
    expect(settle(9.99, [pay(266.68, 'ecocash', 'ZiG')], 26.6948)).toMatchObject({ credit: 0, change: null })
    expect(() => settle(10, [pay(20, 'ecocash')], 0)).toThrow('more than the total')
  })
})

describe('offline work', () => {
  const operation = (name: Operation['name'], payload: Record<string, unknown>): Operation =>
    ({ id: 'o', userId: 'u', branchId: 'b1', name, payload, createdAt: '2026-11-04T08:00:00Z' })
  const queued = operation('record_sale', {
    id: 'new', customer_id: null, discount: 0, items: [{ product_id: 'cap', quantity: 2, unit_price: 25 }],
    payments: [{ method: 'cash', currency: 'USD', amount: 50 }], zig_rate: 0, vat_rate: 0, vat_inclusive: true,
  })
  it('shows a waiting sale and takes its stock, without touching the original', () => {
    const next = withPending(shop, [queued], 'b1')
    expect(next.sales[0]).toMatchObject({ id: 'new', total: 50, pending: true })
    expect(next.stock[0].quantity).toBe(7)
    expect(shop.stock[0].quantity).toBe(9)
    expect(withPending(shop, [queued], 'b2').stock[0].quantity).toBe(9)
  })
  it('shows products, stock, suppliers and purchases that are waiting, in order', () => {
    const product_id = 'cola'
    const next = withPending({ ...shop, suppliers: [], purchases: [] }, [
      operation('save_product', { id: product_id, business_id: 'x', branch_id: 'b1', name: 'Cola', selling_price: 2, cost_price: 1, taxable: true, opening_stock: 10 }),
      operation('save_supplier', { id: 's', business_id: 'x', name: 'Delta' }),
      operation('record_purchase', { id: 'p', branch_id: 'b1', supplier_id: 's', paid: 5, reference: '', notes: '', items: [{ product_id, quantity: 6, unit_cost: 1.5 }] }),
      operation('adjust_stock', { p_id: 'a', p_branch: 'b1', p_product: product_id, p_change: -1, p_note: 'Broken' }),
      operation('transfer_stock', { p_id: 't', p_from: 'b1', p_to: 'b2', p_product: product_id, p_quantity: 4 }),
      { ...operation('adjust_stock', { p_id: 'r', p_branch: 'b1', p_product: product_id, p_change: 100, p_note: '' }), error: 'Refused' },
      operation('record_sale', { ...queued.payload, items: [{ product_id, quantity: 2, unit_price: 2 }] }),
    ], 'b1')
    const left = (branch: string) => next.stock.find((s) => s.product_id === product_id && s.branch_id === branch)?.quantity
    expect([left('b1'), left('b2')]).toEqual([9, 4]) // 10 + 6 - 1 - 4 - 2
    expect(next.products.find((p) => p.id === product_id)).toMatchObject({ name: 'Cola', cost_price: 1.5 })
    expect(next.suppliers).toEqual([expect.objectContaining({ name: 'Delta', balance: 4 })])
    expect(next.purchases).toEqual([expect.objectContaining({ total: 9, supplier_name: 'Delta' })])
    expect(next.sales[0]).toMatchObject({ total: 4, sale_costs: { cost: 3 }, sale_items: [expect.objectContaining({ product_name: 'Cola' })] })
    expect(shop.products.some((p) => p.id === product_id)).toBe(false)
  })
  it('does not count a sale twice once the server has it', () => {
    expect(withPending({ ...shop, sales: [sale('new', 2, '2026-11-04')] }, [queued], 'b1').stock[0].quantity).toBe(9)
  })
})

describe('reports', () => {
  it('takes cost and expenses off sales, and ignores refunds', () => {
    expect(financials(sales, [expense])).toMatchObject({ transactions: 2, total: 75, cost: 15, grossProfit: 60, expenses: 20, netProfit: 40, refunds: 100 })
    expect(financials([], []).margin).toBe(0)
    expect(byMethod(sales)).toEqual([{ label: 'Cash (USD)', count: 2, amount: 75 }])
  })
  it('ranks products, including those that never sold', () => {
    expect(productRanks(shop.products, sales)).toMatchObject([{ name: 'Cap', units: 3, revenue: 75 }, { name: 'Shoe', units: 0 }])
  })
  it('fills days without sales, and groups long periods by month', () => {
    expect(salesOverTime(sales, '2026-11-01', '2026-11-03').map((d) => d.amount)).toEqual([50, 0, 25])
    expect(salesOverTime(sales, '2026-01-31', '2026-12-31')).toHaveLength(12)
  })
  it('exports the same figures to PDF and Excel', async () => {
    const report = buildReport({ business: 'Shop', branches: [{ id: 'b1', name: 'Harare' } as Branch], from: '2026-11-01', to: '2026-11-03', sales, money: [expense], data: shop })
    expect((await (await toPdf(report)).text()).slice(0, 5)).toBe('%PDF-')
    const { default: writeExcel } = await import('write-excel-file/node')
    const { default: readExcel } = await import('read-excel-file/node')
    const sheets = await readExcel(await writeExcel(excelSheets(report) as never).toBuffer())
    expect(sheets[0].data).toContainEqual(['Net profit', 40])
    expect(money(-5)).toBe('-$5.00')
  })
  it('reads a product list, and names the row that is wrong', () => {
    const header = ['name', 'Selling Price', 'Barcode', 'Stock']
    expect(parseProducts([header, ['Oil', '$4.50', 600123, 3], [null, null, null, null]])).toEqual([
      expect.objectContaining({ name: 'Oil', selling_price: 4.5, barcode: '600123', opening_stock: 3, low_stock: 5 })])
    expect(() => parseProducts([header, ['Oil', 'four', '', '']])).toThrow('Row 2')
    expect(() => parseProducts([['Name']])).toThrow('Selling price')
  })
})

describe('access', () => {
  it('matches the roles in the database', () => {
    expect(can({ role: 'admin', permissions: [] }, 'admin')).toBe(true)
    expect(can({ role: 'manager', permissions: [] }, 'admin')).toBe(false)
    expect(can({ role: 'manager', permissions: [] }, 'refund')).toBe(true)
    expect(can({ role: 'cashier', permissions: [] }, 'reports')).toBe(false)
    expect(can({ role: 'cashier', permissions: ['reports'] }, 'reports')).toBe(true)
  })
  it('moves from trial to paid, grace and expired', () => {
    const now = new Date('2027-01-10T00:00:00Z')
    const licence = (trial_end: string, expires_at: string | null, suspended = false) =>
      licenceState({ business_id: '', activation_key: '', trial_end, expires_at, suspended }, now)
    expect(licence('2027-01-11T12:00:00Z', null)).toMatchObject({ active: true, summary: 'Free trial (2 days left)' })
    expect(licence('2027-01-09', null).active).toBe(false)
    expect(licence('2027-01-01', '2027-02-09')).toMatchObject({ active: true, warn: false })
    expect(licence('2027-01-01', '2027-01-08T12:00:00Z')).toMatchObject({ active: true, warn: true })
    expect(licence('2027-01-01', '2027-01-06').active).toBe(false)
    expect(licence('2027-01-01', '2027-02-09', true).active).toBe(false)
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
  it('sends the request the way Pesepay expects', async () => {
    const answer = await encrypt('{"referenceNumber":"R1","redirectUrl":"https://pay"}', key)
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ payload: answer })))
    const keys = { mode: 'test', integrationKey: 'my-key', encryptionKey: key } as const
    expect(await initiatePayment(keys, { amount: 3, currencyCode: 'USD', reason: 'Licence', returnUrl: 'https://a', resultUrl: 'https://b' }))
      .toEqual({ referenceNumber: 'R1', redirectUrl: 'https://pay' })
    const [url, init] = fetch.mock.calls[0]
    fetch.mockRestore()
    expect(url).toBe('https://api.test.sandbox.pesepay.com/payments-engine/v1/payments/initiate')
    expect(init!.headers).toMatchObject({ authorization: 'my-key' })
    expect(JSON.parse(await decrypt(JSON.parse(init!.body as string).payload, key))).toEqual({
      amountDetails: { amount: 3, currencyCode: 'USD' }, reasonForPayment: 'Licence', returnUrl: 'https://a', resultUrl: 'https://b',
    })
  })
  it('accepts a payment only for the right reference and amount', async () => {
    const keys = { mode: 'test', integrationKey: 'my-key', encryptionKey: key } as const
    const check = async (answer: object) => {
      const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ payload: await encrypt(JSON.stringify(answer), key) })))
      return checkPayment(keys, 'R1', { amount: 9, currencyCode: 'USD' }).finally(() => fetch.mockRestore())
    }
    const paid = { referenceNumber: 'R1', transactionStatus: 'SUCCESS', amountDetails: { amount: 9, currencyCode: 'USD' } }
    expect(await check(paid)).toBe('paid')
    expect(await check({ ...paid, transactionStatus: 'PROCESSING' })).toBe('pending')
    await expect(check({ ...paid, amountDetails: { amount: 3, currencyCode: 'USD' } })).rejects.toThrow('instead of')
    await expect(check({ ...paid, amountDetails: undefined })).rejects.toThrow('instead of')
    await expect(check({ ...paid, referenceNumber: 'R2' })).rejects.toThrow('different payment')
  })
  it('treats only SUCCESS as paid', () => {
    expect(toPaymentStatus('SUCCESS')).toBe('paid')
    for (const s of ['PENDING', 'PARTIALLY_PAID', undefined, '200', 'success']) expect(toPaymentStatus(s)).toBe('pending')
    expect(toPaymentStatus('CANCELLED')).toBe('failed')
  })
})
