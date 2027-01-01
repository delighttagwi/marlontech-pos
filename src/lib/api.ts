import { supabase } from './supabase'
import type { Batch, Expense, ExpenseCategory, Product, PurchaseOrder, Sale, ShopData, Subscription } from './types'

const PAGE = 1000 // Supabase returns at most 1000 rows per request.
const BUCKET = 'product-images'

async function fetchAll<T>(table: string, order: string, ascending = false): Promise<T[]> {
  const rows: T[] = []
  for (;;) {
    const { data, error } = await supabase
      .from(table).select('*').order(order, { ascending }).order('id').range(rows.length, rows.length + PAGE - 1)
    if (error) throw error
    rows.push(...(data as T[]))
    if (data.length < PAGE) return rows
  }
}

export async function loadShop(): Promise<ShopData> {
  const [products, batches, purchaseOrders, sales, expenses, subscription] = await Promise.all([
    fetchAll<Product>('products', 'name', true),
    fetchAll<Batch>('batches', 'created_at'),
    fetchAll<PurchaseOrder>('purchase_orders', 'created_at'),
    fetchAll<Sale>('sales', 'created_at'),
    fetchAll<Expense>('expenses', 'created_at'),
    supabase.from('subscriptions').select('trial_end, plan_type, plan_expiry').maybeSingle<Subscription>(),
  ])
  if (subscription.error) throw subscription.error
  return { products, batches, purchaseOrders, sales, expenses, subscription: subscription.data }
}

export interface ProductInput {
  name: string
  category: string
  cost_price: number
  selling_price: number
  stock_quantity: number
}

/** `photo`: a Blob replaces the photo, null removes it, undefined leaves it alone. */
export async function saveProduct(userId: string, input: ProductInput, existing?: Product, photo?: Blob | null) {
  let image_path = existing?.image_path ?? null
  if (photo !== undefined) {
    image_path = null
    if (photo) {
      image_path = `${userId}/${crypto.randomUUID()}.jpg`
      const { error } = await supabase.storage.from(BUCKET).upload(image_path, photo, { contentType: 'image/jpeg' })
      if (error) throw error
    }
  }

  let error
  if (existing) {
    // Send stock only when it was edited, so a sale made meanwhile is not undone.
    const { stock_quantity, ...details } = input
    const stock = stock_quantity === existing.stock_quantity ? {} : { stock_quantity }
    ;({ error } = await supabase
      .from('products')
      .update({ ...details, ...stock, image_path, updated_at: new Date().toISOString() })
      .eq('id', existing.id)
      .select('id')
      .single())
  } else {
    ;({ error } = await supabase.from('products').insert({ ...input, image_path }))
  }

  const unused = error ? image_path : existing?.image_path
  if (photo !== undefined && unused) await supabase.storage.from(BUCKET).remove([unused])
  if (error) throw error
}

export async function addBatch(input: Pick<Batch, 'batch_name' | 'batch_code' | 'supplier_name' | 'notes'>) {
  const { error } = await supabase.from('batches').insert(input)
  if (error) throw error
}

export async function addExpense(input: { category: ExpenseCategory; title: string; amount: number }) {
  const { error } = await supabase.from('expenses').insert(input)
  if (error) throw error
}

export async function recordSale(id: string, productId: string, quantity: number, unitPrice: number, customer: string) {
  const { error } = await supabase.rpc('record_sale', {
    p_id: id, p_product_id: productId, p_quantity: quantity, p_unit_price: unitPrice, p_customer: customer,
  })
  if (error) throw error
}

export async function recordPurchaseOrder(
  id: string, batchId: string, productId: string, quantity: number, unitCost: number,
) {
  const { error } = await supabase.rpc('record_purchase_order', {
    p_id: id, p_batch_id: batchId, p_product_id: productId, p_quantity: quantity, p_unit_cost: unitCost,
  })
  if (error) throw error
}

export async function signedImageUrls(paths: string[]): Promise<Record<string, string>> {
  if (paths.length === 0) return {}
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls(paths, 24 * 60 * 60)
  if (error) throw error
  return Object.fromEntries(data.flatMap((d) => (d.path && d.signedUrl ? [[d.path, d.signedUrl]] : [])))
}

/** Opens Pesepay checkout in this tab. */
export async function startCheckout() {
  const { data, error } = await supabase.functions.invoke<{ redirectUrl: string }>('pesepay-initiate')
  if (error || !data) throw new Error('Could not open Pesepay checkout. Please try again.')
  window.location.assign(data.redirectUrl)
}

export async function checkPayments() {
  const { data, error } = await supabase.functions.invoke<{ paid: boolean; pending: boolean }>('pesepay-status')
  if (error || !data) throw new Error('Could not check your payment. Please try again.')
  return data
}

export async function changePassword(email: string, current: string, next: string) {
  const check = await supabase.auth.signInWithPassword({ email, password: current })
  if (check.error) throw new Error('Your current password is incorrect.')
  const { error } = await supabase.auth.updateUser({ password: next })
  if (error) throw error
}
