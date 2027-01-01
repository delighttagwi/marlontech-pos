import { beforeAll, describe, expect, it } from 'vitest'
import { createDb } from './db'

type Ctx = Awaited<ReturnType<typeof createDb>>
let ctx: Ctx
let alice: string
let bob: string

const addProduct = async (user: string, stock: number) =>
  (await ctx.as<{ id: string }>(user,
    `insert into products (name, cost_price, selling_price, stock_quantity) values ('Cap', 10, 25, $1) returning id`, [stock]))[0].id
const stockOf = async (id: string) =>
  (await ctx.db.query<{ s: number }>('select stock_quantity s from products where id = $1', [id])).rows[0].s
const sell = (user: string | null, product: string, qty: number, id: string = crypto.randomUUID()) =>
  ctx.as<{ total_price: string; customer_name: string }>(user, 'select * from record_sale($1, $2, $3, 25, $4)', [id, product, qty, ' '])

beforeAll(async () => {
  ctx = await createDb()
  alice = await ctx.addUser('alice@example.com')
  bob = await ctx.addUser('bob@example.com')
})

describe('sales', () => {
  it('records the sale and deducts stock', async () => {
    const p = await addProduct(alice, 5)
    const [sale] = await sell(alice, p, 2)
    expect(Number(sale.total_price)).toBe(50)
    expect(sale.customer_name).toBe('Walk-in')
    expect(await stockOf(p)).toBe(3)
  })

  it('refuses to oversell and leaves stock alone', async () => {
    const p = await addProduct(alice, 1)
    await expect(sell(alice, p, 2)).rejects.toThrow('Insufficient stock. Available: 1')
    expect(await stockOf(p)).toBe(1)
  })

  it('does not record a retried sale twice', async () => {
    const p = await addProduct(alice, 5)
    const id = crypto.randomUUID()
    await sell(alice, p, 1, id)
    await sell(alice, p, 1, id)
    expect(await stockOf(p)).toBe(4)
  })

  it('rejects zero and negative quantities', async () => {
    const p = await addProduct(alice, 5)
    await expect(sell(alice, p, 0)).rejects.toThrow('greater than 0')
    await expect(sell(alice, p, -3)).rejects.toThrow('greater than 0')
  })

  it('cannot be written directly, bypassing stock', async () => {
    const p = await addProduct(alice, 5)
    await expect(ctx.as(alice,
      `insert into sales (user_id, product_id, product_name, quantity, unit_price) values ($1, $2, 'x', 1, 1)`, [alice, p]))
      .rejects.toThrow('permission denied')
  })
})

describe('purchase orders', () => {
  const order = (user: string, batch: string, product: string) =>
    ctx.as(user, 'select * from record_purchase_order($1, $2, $3, 20, 5)', [crypto.randomUUID(), batch, product])
  const addBatch = async (user: string) =>
    (await ctx.as<{ id: string }>(user, `insert into batches (batch_code) values ('B-1') returning id`))[0].id

  it('adds stock', async () => {
    const p = await addProduct(alice, 1)
    await order(alice, await addBatch(alice), p)
    expect(await stockOf(p)).toBe(21)
  })

  it("rejects another user's batch or product", async () => {
    const mine = await addProduct(alice, 1)
    await expect(order(alice, await addBatch(bob), mine)).rejects.toThrow('Batch not found')
    await expect(order(bob, await addBatch(bob), mine)).rejects.toThrow('Product not found')
    expect(await stockOf(mine)).toBe(1)
  })
})

describe('separation between accounts', () => {
  it("hides and protects other users' data", async () => {
    const p = await addProduct(alice, 5)
    expect(await ctx.as(bob, 'select * from products where id = $1', [p])).toEqual([])
    expect(await ctx.as(bob, 'update products set name = $2 where id = $1 returning id', [p, 'hacked'])).toEqual([])
    await expect(sell(bob, p, 1)).rejects.toThrow('Product not found')
  })

  it('gives signed-out visitors nothing', async () => {
    await expect(ctx.as(null, 'select * from products')).rejects.toThrow('permission denied')
    await expect(sell(null, crypto.randomUUID(), 1)).rejects.toThrow('permission denied')
  })

  it("keeps product photos in the owner's folder", async () => {
    const add = (user: string, folder: string) =>
      ctx.as(user, `insert into storage.objects (bucket_id, name) values ('product-images', $1)`, [`${folder}/a.jpg`])
    await add(alice, alice)
    await expect(add(bob, alice)).rejects.toThrow('row-level security')
    expect(await ctx.as(bob, 'select * from storage.objects')).toEqual([])
  })
})

describe('subscription', () => {
  it('starts a 3-day trial on sign-up', async () => {
    const [s] = await ctx.as<{ days: number }>(alice,
      `select round(extract(epoch from trial_end - now()) / 86400)::int as days from subscriptions`)
    expect(s.days).toBe(3)
  })

  it('cannot be granted by the user', async () => {
    await expect(ctx.as(alice, `update subscriptions set plan_expiry = now() + interval '1 year'`)).rejects.toThrow('permission denied')
    await expect(ctx.as(alice, `select activate_payment('x')`)).rejects.toThrow('permission denied')
    await expect(ctx.as(alice, `insert into payments (reference, user_id, amount, currency) values ('x', $1, 3, 'USD')`, [alice]))
      .rejects.toThrow('permission denied')
  })

  it('blocks writes but not reads after expiry, and one payment unlocks 30 days once', async () => {
    const carol = await ctx.addUser('carol@example.com')
    const p = await addProduct(carol, 5)
    await ctx.db.query(`update subscriptions set trial_end = now() - interval '1 day' where user_id = $1`, [carol])

    await expect(sell(carol, p, 1)).rejects.toThrow('expired')
    await expect(addProduct(carol, 1)).rejects.toThrow('row-level security')
    expect(await ctx.as(carol, 'select id from products')).toHaveLength(1)

    await ctx.db.query(`insert into payments (reference, user_id, amount, currency) values ('REF', $1, 3, 'USD')`, [carol])
    await ctx.db.query(`select activate_payment('REF')`)
    await ctx.db.query(`select activate_payment('REF')`)
    const [s] = await ctx.as<{ days: number }>(carol,
      `select round(extract(epoch from plan_expiry - now()) / 86400)::int as days from subscriptions`)
    expect(s.days).toBe(30)
    await sell(carol, p, 1)
    expect(await stockOf(p)).toBe(4)
  })
})
