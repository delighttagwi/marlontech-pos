import { operationsOf, removeOperation, saveOperation, type Operation } from './offline'
import { openCheckout } from './native'
import { supabase } from './supabase'
import type {
  Account, Branch, Business, Customer, Licence, Member, MoneyEntry, Product, Purchase, Sale, Shift, ShopData, StockMovement, StockRow, Supplier,
} from './types'

const PAGE = 1000 // Supabase returns at most 1000 rows per request.
const BUCKET = 'product-images'
const SALE = '*, sale_items(*), sale_payments(*), sale_costs(cost)'

// ---------------------------------------------------------------- reading

type Filter = (query: any) => any

async function fetchAll<T>(table: string, filter: Filter, { columns = '*', order = 'created_at', ascending = false, tie = 'id' } = {}) {
  const rows: T[] = []
  for (;;) {
    const { data, error } = await filter(supabase.from(table).select(columns))
      .order(order, { ascending }).order(tie).range(rows.length, rows.length + PAGE - 1)
    if (error) throw error
    rows.push(...(data as T[]))
    if (data.length < PAGE) return rows
  }
}

/** Every business this person belongs to, after connecting any role given to their email address. */
export async function loadAccounts(userId: string): Promise<Account[]> {
  await rpc('claim_memberships')
  const [members, businesses, licences, branches, openable] = await Promise.all([
    fetchAll<Member>('members', (q) => q.eq('user_id', userId).eq('active', true)),
    fetchAll<Business>('businesses', (q) => q),
    fetchAll<Licence>('licences', (q) => q, { order: 'business_id', tie: 'activation_key' }),
    fetchAll<Branch>('branches', (q) => q, { ascending: true }),
    rpc<string[]>('my_branches'),
  ])
  return members.flatMap((member) => {
    const business = businesses.find((b) => b.id === member.business_id)
    if (!business) return []
    const own = branches.filter((b) => b.business_id === business.id)
    return [{
      business, member, licence: licences.find((l) => l.business_id === business.id) ?? null, branches: own,
      openable: own.filter((b) => b.active && openable.includes(b.id)).map((b) => b.id),
    }]
  })
}

type Catalogue = Pick<ShopData, 'products' | 'customers' | 'suppliers'>
type Activity = Omit<ShopData, keyof Catalogue>

export async function loadCatalogue(businessId: string): Promise<Catalogue> {
  const mine: Filter = (q) => q.eq('business_id', businessId)
  const byName = { order: 'name', ascending: true }
  const [products, costs, customers, suppliers] = await Promise.all([
    fetchAll<Product>('products', (q) => mine(q).eq('archived', false), byName),
    fetchAll<{ product_id: string; cost_price: number }>('product_costs', mine, { order: 'product_id', tie: 'business_id' }),
    fetchAll<Customer>('customers', mine, byName),
    fetchAll<Supplier>('suppliers', mine, byName),
  ])
  const cost = new Map(costs.map((c) => [c.product_id, c.cost_price]))
  return { products: products.map((p) => ({ ...p, cost_price: cost.get(p.id) })), customers, suppliers }
}

/** The last 31 days of one shop, and current stock in every shop this person can open. */
export async function loadActivity(branchId: string, openable: string[]): Promise<Activity> {
  const since = new Date(Date.now() - 31 * 86_400_000).toISOString()
  const recent: Filter = (q) => q.eq('branch_id', branchId).gte('created_at', since)
  const [stock, sales, money, purchases, shifts] = await Promise.all([
    fetchAll<StockRow>('branch_stock', (q) => q.in('branch_id', openable), { order: 'product_id', tie: 'branch_id' }),
    fetchAll<Sale>('sales', recent, { columns: SALE }),
    fetchAll<MoneyEntry>('money_entries', recent),
    fetchAll<Purchase>('purchases', recent, { columns: '*, purchase_items(*)' }),
    fetchAll<Shift>('shifts', (q) => q.eq('branch_id', branchId).or(`closed_at.is.null,opened_at.gte.${since}`), { order: 'opened_at' }),
  ])
  return { stock, sales, money, purchases, shifts }
}

/** `from` and `to` are local calendar dates; both days are included in full. */
export async function loadPeriod(branchIds: string[], from: string, to: string) {
  const inPeriod: Filter = (q) => q.in('branch_id', branchIds)
    .gte('created_at', new Date(`${from}T00:00:00`).toISOString()).lte('created_at', new Date(`${to}T23:59:59.999`).toISOString())
  const [sales, money] = await Promise.all([
    fetchAll<Sale>('sales', inPeriod, { columns: SALE }),
    fetchAll<MoneyEntry>('money_entries', inPeriod),
  ])
  return { sales, money }
}

export async function loadStatement(customerId: string) {
  const [sales, money] = await Promise.all([
    fetchAll<Sale>('sales', (q) => q.eq('customer_id', customerId), { columns: SALE }),
    fetchAll<MoneyEntry>('money_entries', (q) => q.eq('customer_id', customerId).eq('kind', 'customer_payment')),
  ])
  return { sales, money }
}

export const loadSupplierHistory = async (supplierId: string) => {
  const [purchases, money] = await Promise.all([
    fetchAll<Purchase>('purchases', (q) => q.eq('supplier_id', supplierId), { columns: '*, purchase_items(*)' }),
    fetchAll<MoneyEntry>('money_entries', (q) => q.eq('supplier_id', supplierId)),
  ])
  return { purchases, money }
}

async function latest<T>(table: string, filter: Filter, order = 'created_at', columns = '*') {
  const { data, error } = await filter(supabase.from(table).select(columns)).order(order, { ascending: false }).limit(200)
  if (error) throw error
  return data as T[]
}

export const loadMembers = (businessId: string) =>
  latest<Member>('members', (q) => q.eq('business_id', businessId), 'created_at', '*, member_branches(branch_id)')
export const loadMovements = (branchId: string) => latest<StockMovement>('stock_movements', (q) => q.eq('branch_id', branchId))
export interface LogEntry { id: string; user_name: string; action: string; details: string; created_at: string }
export const loadActivityLog = (businessId: string) => latest<LogEntry>('activity_log', (q) => q.eq('business_id', businessId))
export interface Device { id: string; name: string; last_email: string; last_seen: string; blocked: boolean }
export const loadDevices = (businessId: string) => latest<Device>('devices', (q) => q.eq('business_id', businessId), 'last_seen')

export interface PlatformAdmin { email: string; full_name: string; is_root: boolean; added_by: string }
export const loadPlatformAdmins = () => latest<PlatformAdmin>('platform_admins', (q) => q)
export const loadPlatformLog = () =>
  latest<{ email: string; action: string; details: string; created_at: string }>('platform_log', (q) => q)

// ---------------------------------------------------------------- writing

class Unreachable extends Error {}

/** Calls a database function. Throws Unreachable if the server could not answer. */
export async function rpc<T = void>(name: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error, status } = await supabase.rpc(name, args)
  if (!error) return data as T
  if (status === 0 || status >= 500 || status === 401) throw new Unreachable('No connection to the server. Please try again.')
  throw new Error(error.message)
}

/** Gives up waiting when the connection is there but nothing answers. */
export const within = <T>(ms: number, work: Promise<T>) => {
  let timer: number | undefined
  const late = new Promise<never>((_, reject) => { timer = window.setTimeout(() => reject(new Unreachable('No connection to the server. Please try again.')), ms) })
  return Promise.race([work, late]).finally(() => window.clearTimeout(timer))
}

/** Sends one piece of work. Stock moves take their values one by one; the rest take a single object. */
export const send = ({ name, payload }: Pick<Operation, 'name' | 'payload'>) =>
  within(15_000, rpc(name, name === 'adjust_stock' || name === 'transfer_stock' ? payload : { p: payload }))

/**
 * For work that must go on without internet. Saves it now if the server answers,
 * otherwise keeps it on this device. Sending twice is safe: the payload carries its own id.
 */
export async function saveOrQueue(userId: string, branchId: string, name: Operation['name'], payload: Record<string, unknown>) {
  // Keep the order: a sale may need a customer that is still waiting to be sent.
  const waiting = (await operationsOf(userId)).some((o) => !o.error)
  if (navigator.onLine && !waiting) {
    try {
      await send({ name, payload })
      return 'saved'
    } catch (e) {
      if (!(e instanceof Unreachable)) throw e
    }
  }
  const now = new Date().toISOString()
  const late = name === 'record_sale' ? { offline: true, sold_at: now } : name === 'record_money' ? { at: now } : {}
  await saveOperation({ id: crypto.randomUUID(), userId, branchId, name, payload: { ...payload, ...late }, createdAt: now })
  return 'queued'
}

let syncing: Promise<number> | null = null

/** Sends waiting work, oldest first. Stops if the connection drops; sets refused items aside. */
export function syncQueue(userId: string): Promise<number> {
  syncing ??= (async () => {
    let sent = 0
    for (const operation of await operationsOf(userId)) {
      if (operation.error) continue
      try {
        await send(operation)
        await removeOperation(operation.id)
        sent++
      } catch (e) {
        if (e instanceof Unreachable) break
        await saveOperation({ ...operation, error: e instanceof Error ? e.message : 'Refused' })
      }
    }
    return sent
  })().finally(() => { syncing = null })
  return syncing
}

export async function uploadPhoto(businessId: string, photo: Blob) {
  const path = `${businessId}/${crypto.randomUUID()}.jpg`
  const { error } = await supabase.storage.from(BUCKET).upload(path, photo, { contentType: 'image/jpeg' })
  if (error) throw error
  return path
}
export const removePhoto = (path: string) => supabase.storage.from(BUCKET).remove([path])

export async function signedImageUrls(paths: string[]): Promise<Record<string, string>> {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls(paths, 24 * 60 * 60)
  if (error) throw error
  return Object.fromEntries(data.flatMap((d) => (d.path && d.signedUrl ? [[d.path, d.signedUrl]] : [])))
}

// ---------------------------------------------------------------- licence and account

/** Opens Pesepay checkout in this tab. */
/** The current price of each licence package, by number of months. */
export async function loadPrices(): Promise<Record<number, number>> {
  const { data, error } = await supabase.from('licence_prices').select('months, price')
  if (error) throw error
  return Object.fromEntries(data.map((p) => [p.months, Number(p.price)]))
}

const CHECKOUT = 'pos-checkout'

export async function startCheckout(businessId: string, months: number) {
  const { data, error } = await supabase.functions.invoke<{ redirectUrl: string; reference: string }>('pesepay-initiate', { body: { businessId, months } })
  if (error || !data) throw new Error('Could not open Pesepay checkout. Please try again.')
  sessionStorage.setItem(CHECKOUT, data.reference) // so the return page asks about this payment and no other
  await openCheckout(data.redirectUrl)
}

/** True if a checkout from the last 7 days (as far back as pesepay-status looks) has no result yet. */
export async function hasUnfinishedPayment(businessId: string) {
  const { data, error } = await supabase.from('payments').select('reference').eq('business_id', businessId).eq('status', 'pending')
    .gte('created_at', new Date(Date.now() - 7 * 86_400_000).toISOString()).limit(1)
  if (error) throw error
  return data.length > 0
}

export interface PaymentCheck {
  payment: { reference: string; status: 'paid' | 'pending' | 'failed'; months: number; amount: number; currency: string } | null
  /** True if this check confirmed any payment. */
  confirmed: boolean
}

/** Asks the server about one payment, or about the latest if none is named. */
export async function checkPayments(reference?: string | null): Promise<PaymentCheck> {
  const { data, error } = await supabase.functions.invoke<PaymentCheck>('pesepay-status', { body: reference ? { reference } : {} })
  if (error || !data) throw new Error('Could not check your payment. Please try again.')
  return data
}

/** The checkout that was started in this tab. */
export const currentCheckout = () => sessionStorage.getItem(CHECKOUT)

export async function changePassword(email: string, current: string, next: string) {
  const check = await supabase.auth.signInWithPassword({ email, password: current })
  if (check.error) throw new Error('Your current password is incorrect.')
  const { error } = await supabase.auth.updateUser({ password: next })
  if (error) throw error
}

/** This device only. The default would also sign the person out of every other till. */
export const signOut = () => supabase.auth.signOut({ scope: 'local' })

/** A random id kept in this browser, so the owner can recognise and block a device. */
export function deviceId() {
  let id = localStorage.getItem('pos-device')
  if (!id) localStorage.setItem('pos-device', (id = crypto.randomUUID()))
  return id
}
