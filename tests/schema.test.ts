import { beforeAll, describe, expect, it } from 'vitest'
import { totals } from '../src/lib/cart'
import { PLANS } from '../src/config'
import { createDb } from './db'

type Ctx = Awaited<ReturnType<typeof createDb>>
let ctx: Ctx
let owner: string, manager: string, cashier: string, stranger: string
let business: string, harare: string, bulawayo: string

const uuid = () => crypto.randomUUID() as string
const call = async <T = unknown>(user: string | null, fn: string, ...args: unknown[]) =>
  (await ctx.as<{ r: T }>(user, `select ${fn}(${args.map((_, i) => `$${i + 1}`).join()}) as r`, args))[0].r
const one = async (sql: string, ...args: unknown[]) => (await ctx.db.query<Record<string, any>>(sql, args)).rows[0]

const addProduct = async (stock: number, price = 25, extra = {}) => {
  const id = uuid()
  await call(owner, 'save_product', { id, business_id: business, branch_id: harare, name: 'Cap', selling_price: price, cost_price: 10, opening_stock: stock, ...extra })
  return id
}
const stockOf = async (product: string, branch = harare) =>
  Number((await one('select quantity from branch_stock where product_id = $1 and branch_id = $2', product, branch))?.quantity ?? 0)
const sale = (product: string, quantity: number, changes: Record<string, unknown> = {}) => ({
  id: uuid(), branch_id: harare, items: [{ product_id: product, quantity, unit_price: 25 }],
  payments: [{ method: 'cash', currency: 'USD', amount: quantity * 25 }], ...changes,
})
const sell = async (user: string | null, product: string, quantity: number, changes: Record<string, unknown> = {}) => {
  const p = sale(product, quantity, changes)
  await call(user, 'record_sale', p)
  return p.id as string
}
const addMember = (by: string, email: string, role: string, branches: string[], extra = {}) =>
  call(by, 'save_member', { id: uuid(), business_id: business, email, role, branches, ...extra })
const settings = (changes = {}) => call(owner, 'save_business', {
  id: business, name: 'Shop', business_type: '', phone: '', address: '', receipt_footer: '',
  zig_rate: 25, vat_rate: 0, vat_inclusive: true, loyalty_rate: 1, session_minutes: 30, ...changes,
})

beforeAll(async () => {
  ctx = await createDb()
  owner = await ctx.addUser('owner@example.com')
  manager = await ctx.addUser('manager@example.com')
  cashier = await ctx.addUser('Cashier@Example.com')
  stranger = await ctx.addUser('stranger@example.com')
  business = await call(owner, 'create_business', { name: 'Shop', branches: [{ name: 'Harare' }, { name: 'Bulawayo' }] })
  harare = (await one(`select id from branches where name = 'Harare'`)).id
  bulawayo = (await one(`select id from branches where name = 'Bulawayo'`)).id
  await addMember(owner, 'manager@example.com', 'manager', [harare])
  await addMember(owner, 'cashier@example.com', 'cashier', [harare])
  await call(manager, 'claim_memberships')
  await call(cashier, 'claim_memberships')
  await call(stranger, 'create_business', { name: 'Other', branches: [{ name: 'Mutare' }] })
  await settings()
})

describe('business setup', () => {
  it('needs a shop, and allows one business per owner', async () => {
    const person = await ctx.addUser('new@example.com')
    await expect(call(person, 'create_business', { name: 'X', branches: [] })).rejects.toThrow('at least one shop')
    await expect(call(owner, 'create_business', { name: 'X', branches: [{ name: 'Y' }] })).rejects.toThrow('already have a business')
  })
  it('opens only the assigned shops', async () => {
    const open = async (user: string) => (await ctx.as<{ b: string }>(user, 'select my_branches() as b')).map((r) => r.b).sort()
    expect(await open(owner)).toEqual([harare, bulawayo].sort())
    expect(await open(manager)).toEqual([harare])
    expect(await open(cashier)).toEqual([harare])
  })
  it('does not give a role to an unconfirmed email address', async () => {
    await addMember(owner, 'late@example.com', 'manager', [harare])
    const late = await ctx.addUser('late@example.com')
    await ctx.db.query('update auth.users set email_confirmed_at = null where id = $1', [late])
    await call(late, 'claim_memberships')
    expect(await ctx.as(late, 'select * from businesses')).toEqual([])
    await ctx.db.query('update auth.users set email_confirmed_at = now() where id = $1', [late])
    await call(late, 'claim_memberships')
    expect(await ctx.as(late, 'select * from businesses')).toHaveLength(1)
  })
  it('stops access at once when someone is disabled', async () => {
    const id = uuid()
    const person = await ctx.addUser('leaver@example.com')
    const p = { id, business_id: business, email: 'leaver@example.com', role: 'manager', branches: [harare] }
    await call(owner, 'save_member', p)
    await call(person, 'claim_memberships')
    expect(await ctx.as(person, 'select * from branches')).not.toHaveLength(0)
    await call(owner, 'save_member', { ...p, active: false })
    expect(await ctx.as(person, 'select * from branches')).toEqual([])
  })
  it('protects roles', async () => {
    await expect(addMember(manager, 'x@example.com', 'cashier', [harare])).rejects.toThrow('permission')
    await expect(addMember(cashier, 'x@example.com', 'admin', [])).rejects.toThrow('permission')
    await expect(addMember(owner, 'x@example.com', 'owner', [])).rejects.toThrow('Choose a role')
    const other = (await one(`select id from branches where name = 'Mutare'`)).id
    await expect(addMember(owner, 'x@example.com', 'cashier', [other])).rejects.toThrow('Shop not found')
    const admin = await ctx.addUser('admin@example.com')
    await addMember(owner, 'admin@example.com', 'admin', [])
    await call(admin, 'claim_memberships')
    await expect(addMember(admin, 'y@example.com', 'admin', [])).rejects.toThrow('Only the owner')
    const ownerRow = (await one(`select id from members where role = 'owner' and business_id = $1`, business)).id
    await expect(call(admin, 'save_member', { id: ownerRow, business_id: business, email: 'z@example.com', role: 'cashier', branches: [harare] }))
      .rejects.toThrow('cannot be changed')
  })
})

describe('separation', () => {
  it('hides one business from another', async () => {
    const p = await addProduct(5)
    await sell(cashier, p, 1)
    for (const table of ['products', 'sales', 'sale_items', 'branch_stock', 'members', 'customers', 'licences']) {
      const rows = await ctx.as<Record<string, any>>(stranger, `select * from ${table}`)
      expect(rows.filter((r) => r.business_id === business || r.branch_id === harare), table).toEqual([])
    }
    await expect(sell(stranger, p, 1)).rejects.toThrow('permission')
    await expect(call(stranger, 'save_product', { id: p, business_id: business, name: 'hacked', selling_price: 1 })).rejects.toThrow('permission')
    const theirs = (await one(`select id from businesses where name = 'Other'`)).id
    await expect(call(stranger, 'save_product', { id: p, business_id: theirs, name: 'hacked', selling_price: 1 })).rejects.toThrow('not found')
  })
  it('hides cost, profit and colleagues from cashiers', async () => {
    const p = await addProduct(5)
    await sell(manager, p, 1)
    const mine = await sell(cashier, p, 1)
    expect(await ctx.as(cashier, 'select * from product_costs')).toEqual([])
    expect(await ctx.as(cashier, 'select * from sale_costs')).toEqual([])
    const seen = await ctx.as<{ id: string; created_by: string }>(cashier, 'select id, created_by from sales')
    expect(seen.map((s) => s.id)).toContain(mine)
    expect(seen.every((s) => s.created_by === cashier)).toBe(true)
    expect((await ctx.as(manager, 'select * from sale_costs')).length).toBeGreaterThan(1)
  })
  it('keeps staff out of shops they are not assigned to', async () => {
    const p = await addProduct(5)
    await call(owner, 'transfer_stock', uuid(), harare, bulawayo, p, 2)
    await expect(sell(manager, p, 1, { branch_id: bulawayo })).rejects.toThrow('in this shop')
    expect(await ctx.as(manager, 'select * from branch_stock where branch_id = $1', [bulawayo])).toEqual([])
  })
  it('allows no direct writes, internal functions or signed-out access', async () => {
    await expect(ctx.as(owner, `update branch_stock set quantity = 99`)).rejects.toThrow('permission denied')
    await expect(ctx.as(owner, `update licences set expires_at = now() + interval '9 years'`)).rejects.toThrow('permission denied')
    for (const sql of [`extend_licence('x', 1)`, `activate_payment('x')`, `move_stock(null, null, 1, 'sale', null)`, `suspend_licence('x', false)`]) {
      await expect(ctx.as(owner, `select ${sql}`)).rejects.toThrow('permission denied')
    }
    await expect(ctx.as(null, 'select * from products')).rejects.toThrow('permission denied')
    await expect(call(null, 'record_sale', {})).rejects.toThrow('permission denied')
  })
  it('keeps product photos in the business folder', async () => {
    const add = (user: string) => ctx.as(user, `insert into storage.objects (bucket_id, name) values ('product-images', $1)`, [`${business}/a.jpg`])
    await add(manager)
    await expect(add(cashier)).rejects.toThrow('row-level security')
    await expect(add(stranger)).rejects.toThrow('row-level security')
    expect(await ctx.as(cashier, 'select * from storage.objects')).toHaveLength(1)
    expect(await ctx.as(stranger, 'select * from storage.objects')).toEqual([])
  })
})

describe('sales', () => {
  it('records a basket once, even when sent twice', async () => {
    const p = await addProduct(5)
    const payload = sale(p, 2)
    await call(cashier, 'record_sale', payload)
    await call(cashier, 'record_sale', payload)
    expect(await stockOf(p)).toBe(3)
    expect(await one('select total::float, credit::float, cashier_name from sales where id = $1', payload.id)).toMatchObject({ total: 50, credit: 0 })
  })
  it('refuses overselling, bad quantities and empty baskets', async () => {
    const p = await addProduct(1)
    await expect(sell(cashier, p, 2)).rejects.toThrow('Not enough stock')
    await expect(sell(cashier, p, -1)).rejects.toThrow('greater than 0')
    await expect(sell(cashier, p, 1, { items: [] })).rejects.toThrow('empty')
    expect(await stockOf(p)).toBe(1)
  })
  it('keeps prices and discounts away from cashiers', async () => {
    const p = await addProduct(9)
    const cheap = { items: [{ product_id: p, quantity: 1, unit_price: 1 }], payments: [{ method: 'cash', currency: 'USD', amount: 1 }] }
    await expect(sell(cashier, p, 1, cheap)).rejects.toThrow('cannot change')
    await expect(sell(cashier, p, 1, { discount: 5, payments: [{ method: 'cash', currency: 'USD', amount: 20 }] })).rejects.toThrow('discounts')
    await sell(manager, p, 1, cheap)
  })
  it('splits payments across methods and currencies', async () => {
    const p = await addProduct(9)
    const id = await sell(cashier, p, 1, { payments: [{ method: 'ecocash', currency: 'USD', amount: 10 }, { method: 'cash', currency: 'ZiG', amount: 375 }] })
    expect((await one('select credit::float from sales where id = $1', id)).credit).toBe(0)
    await expect(sell(cashier, p, 1, { payments: [{ method: 'cash', currency: 'USD', amount: 30 }] })).rejects.toThrow('more than the total')
    await expect(sell(cashier, p, 1, { payments: [{ method: 'bitcoin', currency: 'USD', amount: 25 }] })).rejects.toThrow()
  })
  it('limits credit, and tracks what a customer owes', async () => {
    const p = await addProduct(9)
    const customer = uuid()
    const c = { id: customer, business_id: business, name: 'Tendai', credit_limit: 30 }
    await call(cashier, 'save_customer', c)
    await expect(sell(cashier, p, 1, { payments: [] })).rejects.toThrow('Choose a customer')
    await expect(sell(cashier, p, 1, { payments: [], customer_id: customer })).rejects.toThrow('credit limit') // a cashier cannot set it
    await call(manager, 'save_customer', c)
    const id = await sell(cashier, p, 1, { payments: [], customer_id: customer })
    const state = () => one('select balance::float, points::float from customers where id = $1', customer)
    expect(await state()).toEqual({ balance: 25, points: 25 })
    await call(cashier, 'record_money', { id: uuid(), branch_id: harare, kind: 'customer_payment', customer_id: customer, amount: 10 })
    expect((await state()).balance).toBe(15)
    await call(manager, 'refund_sale', id, 'returned')
    expect(await state()).toEqual({ balance: -10, points: 0 })
  })
  it('agrees with the till to the cent', async () => {
    for (const vat_inclusive of [true, false]) {
      const vat = { vat_rate: 15.5, vat_inclusive }
      await settings(vat)
      for (let i = 0; i < 25; i++) {
        const lines = await Promise.all([0, 1, 2].map(async (n) => {
          const unit_price = Math.round(Math.random() * 3000) / 100
          const quantity = Math.ceil(Math.random() * 5000) / 1000
          return { product_id: await addProduct(9, unit_price, { taxable: n > 0 }), name: '', quantity, unit_price, taxable: n > 0 }
        }))
        const expected = totals(lines, Math.min(0.37, totals(lines, 0, vat).subtotal), vat)
        const id = await sell(manager, '', 0, {
          items: lines, discount: expected.discount, payments: expected.total ? [{ method: 'cash', currency: 'USD', amount: expected.total }] : [],
        })
        expect(await one('select subtotal::float, discount::float, vat::float, total::float from sales where id = $1', id)).toEqual(expected)
      }
    }
    await settings()
  })
  it('accepts late offline sales and flags what needs checking', async () => {
    const p = await addProduct(1)
    const id = await sell(cashier, p, 3, { offline: true, sold_at: '2020-01-01', zig_rate: 20, vat_rate: 0, vat_inclusive: true })
    expect(await stockOf(p)).toBe(-2)
    const row = await one(`select review_note, created_at > now() - interval '31 days' as recent from sales where id = $1`, id)
    expect(row.recent).toBe(true)
    expect(row.review_note).toContain('Sold more Cap')
    expect(row.review_note).toContain('older exchange')
  })
})

describe('refunds', () => {
  it('needs approval when a cashier asks', async () => {
    const p = await addProduct(5)
    const id = await sell(cashier, p, 2)
    expect(await call(cashier, 'refund_sale', id, 'wrong size')).toBe('refund_requested')
    expect(await stockOf(p)).toBe(3)
    expect(await call(manager, 'refund_sale', id, '')).toBe('refunded')
    expect(await stockOf(p)).toBe(5)
    await expect(call(manager, 'refund_sale', id, '')).rejects.toThrow('already')
    expect((await one('select refund_reason from sales where id = $1', id)).refund_reason).toBe('wrong size')
  })
})

describe('stock', () => {
  it('moves between shops once, and never below zero', async () => {
    const p = await addProduct(5)
    const id = uuid()
    await call(manager, 'transfer_stock', id, harare, bulawayo, p, 3)
    await call(manager, 'transfer_stock', id, harare, bulawayo, p, 3)
    expect([await stockOf(p), await stockOf(p, bulawayo)]).toEqual([2, 3])
    await expect(call(manager, 'transfer_stock', uuid(), harare, bulawayo, p, 3)).rejects.toThrow('Not enough')
    await expect(call(manager, 'adjust_stock', uuid(), harare, p, -3, 'lost')).rejects.toThrow('below zero')
    await expect(call(cashier, 'adjust_stock', uuid(), harare, p, -1, 'lost')).rejects.toThrow('permission')
  })
  it('receives purchases and tracks supplier debt', async () => {
    const p = await addProduct(0)
    const supplier = uuid()
    await call(manager, 'save_supplier', { id: supplier, business_id: business, name: 'Wholesale' })
    const purchase = { id: uuid(), branch_id: harare, supplier_id: supplier, items: [{ product_id: p, quantity: 10, unit_cost: 12 }], paid: 50 }
    await call(manager, 'record_purchase', purchase)
    await call(manager, 'record_purchase', purchase)
    expect(await stockOf(p)).toBe(10)
    expect((await one('select cost_price::float c from product_costs where product_id = $1', p)).c).toBe(12)
    expect((await one('select balance::float b from suppliers where id = $1', supplier)).b).toBe(70)
    await expect(call(manager, 'record_purchase', { ...purchase, id: uuid(), supplier_id: null })).rejects.toThrow('Choose a supplier')
  })
  it('imports all rows or none, and refuses a barcode used twice', async () => {
    const row = (barcode: string) => ({ id: uuid(), business_id: business, branch_id: harare, name: 'Imported', selling_price: 1, barcode, opening_stock: 2 })
    // pg sends a JS array as a Postgres array, so pass JSON text.
    const load = (rows: unknown[]) => ctx.as(manager, 'select import_products($1::text::jsonb)', [JSON.stringify(rows)])
    await expect(load([row('111'), row('111')])).rejects.toThrow('already uses')
    await load([row('111'), row('222')])
    expect((await one(`select count(*)::int n from products where name = 'Imported'`)).n).toBe(2)
  })
})

describe('shifts', () => {
  it('compares counted cash with what should be there', async () => {
    const p = await addProduct(9)
    const shift = uuid()
    await call(cashier, 'open_shift', shift, harare, 20, 0)
    await expect(call(cashier, 'open_shift', uuid(), harare, 0, 0)).rejects.toThrow('already have an open shift')
    await sell(cashier, p, 2) // 50 cash
    await sell(cashier, p, 1, { payments: [{ method: 'ecocash', currency: 'USD', amount: 25 }] })
    await sell(cashier, p, 1, { payments: [{ method: 'cash', currency: 'ZiG', amount: 625 }] })
    await call(cashier, 'record_money', { id: uuid(), branch_id: harare, kind: 'cash_out', amount: 5, description: 'change' })
    await call(cashier, 'close_shift', shift, 64, 625, '')
    expect(await one('select expected_usd::float, expected_zig::float, counted_usd::float from shifts where id = $1', shift))
      .toEqual({ expected_usd: 65, expected_zig: 625, counted_usd: 64 })
    await expect(call(cashier, 'record_money', { id: uuid(), branch_id: harare, kind: 'expense', amount: 5 })).rejects.toThrow('permission')
  })
})

describe('licence', () => {
  it('starts with 3 days, has a grace period only after paying, and one payment counts once', async () => {
    const p = await addProduct(50)
    const set = (trial: string, paid: string | null) => ctx.db.query(
      `update licences set trial_end = now() + $2::interval, expires_at = now() + $3::interval where business_id = $1`, [business, trial, paid])
    expect((await one(`select round(extract(epoch from trial_end - now()) / 86400)::int d from licences where business_id = $1`, business)).d).toBe(3)

    await set('-1 day', null)
    await expect(sell(cashier, p, 1)).rejects.toThrow('expired')
    expect((await ctx.as(owner, 'select id from products')).length).toBeGreaterThan(0) // still readable
    await set('-1 day', '-2 days')
    await sell(cashier, p, 1)
    await set('-1 day', '-4 days')
    await expect(sell(cashier, p, 1)).rejects.toThrow('expired')

    await ctx.db.query(`insert into payments (reference, business_id, months, amount, currency) values ('REF', $1, 3, 9, 'USD')`, [business])
    await ctx.db.query(`select activate_payment('REF')`)
    await ctx.db.query(`select activate_payment('REF')`)
    expect((await one(`select expires_at = now() + interval '3 months' or expires_at between now() + interval '88 days' and now() + interval '93 days' ok from licences where business_id = $1`, business)).ok).toBe(true)
    await sell(cashier, p, 1)

    const key = (await one('select activation_key k from licences where business_id = $1', business)).k
    await ctx.db.query('select suspend_licence($1, true)', [key])
    await expect(sell(cashier, p, 1)).rejects.toThrow('expired')
    await ctx.db.query('select suspend_licence($1, false)', [key])
  })
})

describe('unfinished payments', () => {
  it('are handed out once every 4 minutes, and only by the server', async () => {
    await ctx.db.query(`insert into payments (reference, business_id, months, amount, currency, status, created_at) values
      ('NEW', $1, 1, 3, 'USD', 'pending', now()), ('DUE', $1, 1, 3, 'USD', 'pending', now() - interval '10 minutes'),
      ('OLD', $1, 1, 3, 'USD', 'pending', now() - interval '8 days'), ('DONE', $1, 1, 3, 'USD', 'failed', now() - interval '10 minutes')`, [business])
    const claim = async () => (await ctx.db.query<{ r: string }>('select claim_unfinished_payments() r')).rows.map((x) => x.r)
    expect(await claim()).toEqual(['DUE'])
    expect(await claim()).toEqual([])
    await expect(call(owner, 'claim_unfinished_payments')).rejects.toThrow('permission denied')
  })
})

describe('IT administrators', () => {
  const root = 'delighttagwi@gmail.com'
  it('needs the confirmed address, and refuses everyone else', async () => {
    const person = await ctx.addUser(root)
    await ctx.db.query('update auth.users set email_confirmed_at = null where id = $1', [person])
    expect(await call(person, 'is_platform_admin')).toBe(false)
    for (const user of [owner, cashier, person]) {
      await expect(call(user, 'platform_businesses')).rejects.toThrow('Only IT administrators')
      await expect(call(user, 'platform_activity')).rejects.toThrow('Only IT administrators')
      await expect(call(user, 'platform_extend_licence', business, 12)).rejects.toThrow('Only IT administrators')
      await expect(call(user, 'platform_suspend_licence', business, true)).rejects.toThrow('Only IT administrators')
      await expect(call(user, 'add_platform_admin', 'owner@example.com', '')).rejects.toThrow('Only IT administrators')
      await expect(call(user, 'remove_platform_admin', root)).rejects.toThrow('Only IT administrators')
      await expect(ctx.as(user, `insert into platform_admins (email) values ('owner@example.com')`)).rejects.toThrow('permission denied')
      expect(await ctx.as(user, 'select * from platform_admins')).toEqual([])
    }
    await ctx.db.query('update auth.users set email_confirmed_at = now() where id = $1', [person])
    expect(await call(person, 'is_platform_admin')).toBe(true)
  })
  it('sees every business, manages licences and adds others, without joining a business', async () => {
    const admin = (await one('select id from auth.users where email = $1', root)).id
    const rows = await call<Record<string, any>[]>(admin, 'platform_businesses')
    expect(rows).toHaveLength(2)
    expect(rows.find((r) => r.id === business)).toMatchObject({ owner_email: 'owner@example.com', shops: 2 })
    await call(admin, 'platform_suspend_licence', business, true)
    const p = await one('select id from products limit 1')
    await expect(sell(cashier, p.id, 1)).rejects.toThrow('expired')
    await call(admin, 'platform_suspend_licence', business, false)
    await call(admin, 'platform_extend_licence', business, 1)
    await expect(call(admin, 'platform_extend_licence', business, 99)).rejects.toThrow('between 1 and 36')
    await expect(sell(admin, p.id, 1)).rejects.toThrow('permission')

    await call(admin, 'add_platform_admin', ' Helper@Example.com ', 'Helper')
    const helper = await ctx.addUser('helper@example.com')
    expect(await call(helper, 'platform_businesses')).toHaveLength(2)
    await expect(call(helper, 'remove_platform_admin', root)).rejects.toThrow('cannot be removed')
    await expect(call(admin, 'remove_platform_admin', root)).rejects.toThrow('remove yourself')
    await call(admin, 'remove_platform_admin', 'helper@example.com')
    await expect(call(helper, 'platform_businesses')).rejects.toThrow('Only IT administrators')
    expect((await ctx.as(admin, 'select * from platform_log')).length).toBe(5)
  })
  it('lets only the main administrator change licence prices', async () => {
    const admin = (await one('select id from auth.users where email = $1', root)).id
    const prices = async (user: string | null) => Object.fromEntries((await ctx.as<{ months: number; price: string }>(user, 'select * from licence_prices'))
      .map((p) => [p.months, Number(p.price)]))
    expect(await prices(owner)).toEqual(Object.fromEntries(PLANS.map((p) => [p.months, p.price]))) // what the app shows first
    await expect(prices(null)).rejects.toThrow('permission denied')

    await call(admin, 'add_platform_admin', 'second@example.com', '')
    const second = await ctx.addUser('second@example.com')
    for (const user of [owner, cashier, second]) {
      await expect(call(user, 'set_licence_prices', { 1: 1 })).rejects.toThrow('Only the main administrator')
      await expect(ctx.as(user, 'update licence_prices set price = 1')).rejects.toThrow('permission denied')
    }
    for (const bad of [{ 1: 0 }, { 1: -3 }, { 1: null }, { 1: 'NaN' }, { 1: 99999 }, { 2: 5 }]) {
      await expect(call(admin, 'set_licence_prices', bad)).rejects.toThrow('between $0.50')
    }
    await call(admin, 'set_licence_prices', { 1: 5, 3: 12.5, 6: 18 })
    expect(await prices(owner)).toEqual({ 1: 5, 3: 12.5, 6: 18, 12: 36 })
    expect(await one(`select details from platform_log where action = 'Licence prices changed'`))
      .toEqual({ details: '1 month(s): $3.00 to $5.00, 3 month(s): $9.00 to $12.50' })
  })
})

describe('carrying over accounts from the first version', () => {
  it('keeps products, stock, sales, purchases, expenses and the plan', async () => {
    const old = await createDb({
      file: 'business_platform',
      run: (db) => db.exec(`
        insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000001', 'Old@Example.com'), ('00000000-0000-0000-0000-000000000002', 'empty@example.com');
        update subscriptions set plan_type = 'PRO', plan_expiry = now() + interval '20 days' where user_id = '00000000-0000-0000-0000-000000000001';
        insert into products (id, user_id, name, cost_price, selling_price, stock_quantity) values ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-000000000001', 'Cap', 5, 25, 9);
        insert into batches (id, user_id, batch_code, supplier_name) values ('00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-000000000001', 'B-1', ' Wholesale ');
        insert into purchase_orders (user_id, batch_id, product_id, product_name, quantity, unit_cost) values ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000a', 'Cap', 20, 5);
        insert into sales (user_id, product_id, product_name, quantity, unit_price) values ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'Cap', 2, 25);
        insert into expenses (user_id, category, title, amount) values ('00000000-0000-0000-0000-000000000001', 'Daily Expenses', 'Lunch', 3);`),
    })
    const user = '00000000-0000-0000-0000-000000000001'
    const first = async (sql: string) => (await old.as<Record<string, any>>(user, sql))[0]
    expect((await first('select quantity::float q from branch_stock')).q).toBe(9)
    expect(await first('select total::float, (select cost::float from sale_costs) as cost from sales')).toEqual({ total: 50, cost: 10 })
    expect(await first('select total::float, supplier_id is not null as linked from purchases')).toEqual({ total: 100, linked: true })
    expect((await first(`select amount_usd::float a from money_entries where kind = 'expense'`)).a).toBe(3)
    expect((await first(`select expires_at > now() + interval '19 days' ok from licences`)).ok).toBe(true)
    expect((await first('select email from members')).email).toBe('old@example.com')
    // Someone who never used the app creates their business as a new person would.
    expect((await old.db.query(`select * from businesses where owner_id = '00000000-0000-0000-0000-000000000002'`)).rows).toEqual([])
  })
})
