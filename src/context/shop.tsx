import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { can as memberCan } from '../lib/access'
import { deviceId, loadActivity, loadCatalogue, rpc, saveOrQueue, signedImageUrls, syncQueue } from '../lib/api'
import { errorMessage } from '../lib/format'
import { operationsOf, readCache, writeCache, type Operation } from '../lib/offline'
import { withPending } from '../lib/pending'
import { stockOf } from '../lib/stats'
import { supabase } from '../lib/supabase'
import type { Permission, ShopData } from '../lib/types'
import { useAccount } from './account'

const CATALOGUE = ['products', 'customers', 'suppliers']
const ACTIVITY = ['branch_stock', 'sales', 'money_entries', 'purchases', 'shifts']
const ACCOUNT: [table: string, column: string][] =
  [['businesses', 'id'], ['branches', 'business_id'], ['licences', 'business_id'], ['members', 'business_id']]

const EMPTY: ShopData = { products: [], customers: [], suppliers: [], stock: [], sales: [], money: [], purchases: [], shifts: [] }

interface Shop {
  /** Null until something has loaded, from the server or from this device. */
  data: ShopData | null
  error: string | null
  online: boolean
  blocked: boolean
  images: Record<string, string>
  operations: Operation[]
  can: (permission: Permission) => boolean
  stock: (productId: string) => number
  refresh: () => Promise<void>
  /** Saves now, or keeps the work on this device until there is internet. */
  save: (name: Operation['name'], payload: Record<string, unknown>) => Promise<'saved' | 'queued'>
}

const ShopContext = createContext<Shop | null>(null)

export function ShopProvider({ children }: { children: ReactNode }) {
  const { user, account, branch, reloadAccounts } = useAccount()
  const businessId = account.business.id
  const branchId = branch.id
  const openable = account.openable.join()
  const [loaded, setLoaded] = useState<ShopData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [online, setOnline] = useState(navigator.onLine)
  const [blocked, setBlocked] = useState(false)
  const [images, setImages] = useState<Record<string, string>>({})
  const [operations, setOperations] = useState<Operation[]>([])
  const latest = useRef({ catalogue: 0, activity: 0 })

  const load = useCallback(async (part: 'catalogue' | 'activity' | 'all') => {
    // A slower, older request must not overwrite newer data.
    const run = async <T extends Partial<ShopData>>(key: 'catalogue' | 'activity', request: Promise<T>) => {
      const number = ++latest.current[key]
      const next = await request
      return number === latest.current[key] ? next : {}
    }
    try {
      const [catalogue, activity] = await Promise.all([
        part === 'activity' ? {} : run('catalogue', loadCatalogue(businessId)),
        part === 'catalogue' ? {} : run('activity', loadActivity(branchId, openable.split(','))),
      ])
      setLoaded((old) => ({ ...EMPTY, ...old, ...catalogue, ...activity }))
      setError(null)
    } catch (e) {
      setError(errorMessage(e))
    }
  }, [businessId, branchId, openable])

  const refresh = useCallback(() => load('all'), [load])
  const readQueue = useCallback(
    () => operationsOf(user.id).then(setOperations, (e) => console.error('Could not read the offline queue', e)), [user.id])
  const sync = useCallback(async () => {
    if (navigator.onLine && (await syncQueue(user.id)) > 0) await refresh()
  }, [user.id, refresh])

  // Load once, then reload whenever this shop changes on any device.
  const cacheKey = `shop:${user.id}:${branchId}`
  useEffect(() => {
    let stopped = false
    void readCache<ShopData>(cacheKey).then((cached) => { if (cached && !stopped) setLoaded((old) => old ?? cached) })
    void readQueue()
    void sync()
    void refresh()

    const timers: Record<string, number> = {}
    const soon = (key: string, action: () => void) => () => {
      window.clearTimeout(timers[key])
      timers[key] = window.setTimeout(action, 400)
    }
    const channel = supabase.channel(`shop-${branchId}`)
    const watch = (table: string, filter: string, action: () => void) =>
      channel.on('postgres_changes', { event: '*', schema: 'public', table, filter }, action)
    for (const t of CATALOGUE) watch(t, `business_id=eq.${businessId}`, soon('catalogue', () => load('catalogue')))
    for (const t of ACTIVITY) watch(t, `branch_id=eq.${branchId}`, soon('activity', () => load('activity')))
    for (const [t, column] of ACCOUNT) watch(t, `${column}=eq.${businessId}`, soon('account', reloadAccounts))
    channel.subscribe()

    const onOnline = () => {
      setOnline(true)
      void sync().then(refresh)
    }
    const onOffline = () => setOnline(false)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    window.addEventListener('pos:queue', readQueue)
    // A browser can believe it is online when the internet is down, so keep trying.
    const retry = window.setInterval(sync, 30_000)
    return () => {
      stopped = true
      Object.values(timers).forEach(window.clearTimeout)
      window.clearInterval(retry)
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
      window.removeEventListener('pos:queue', readQueue)
      void supabase.removeChannel(channel)
    }
  }, [businessId, branchId, cacheKey, load, refresh, sync, readQueue, reloadAccounts])

  useEffect(() => {
    if (loaded) void writeCache(cacheKey, loaded)
  }, [loaded, cacheKey])

  useEffect(() => {
    const name = `${/Android|iPhone|iPad|Windows|Mac|Linux/.exec(navigator.userAgent)?.[0] ?? 'Unknown'} device`
    rpc<boolean>('register_device', { p_id: deviceId(), p_business: businessId, p_name: name })
      .then(setBlocked, () => {}) // offline: checked again next time
  }, [businessId])

  // Photos are private, so each needs a temporary signed link.
  useEffect(() => {
    const missing = (loaded?.products ?? []).flatMap((p) => (p.image_path && !(p.image_path in images) ? [p.image_path] : []))
    if (missing.length === 0 || !online) return
    let cancelled = false
    signedImageUrls(missing).then((urls) => {
      // Photos without a link are remembered as '', or this would ask for them forever.
      if (!cancelled) setImages((old) => ({ ...old, ...Object.fromEntries(missing.map((path) => [path, urls[path] ?? ''])) }))
    }, (e) => console.error('Could not load product photos', e))
    return () => { cancelled = true }
  }, [loaded, images, online])

  const data = useMemo(() => loaded && withPending(loaded, operations, branchId), [loaded, operations, branchId])
  const value = useMemo<Shop>(() => ({
    data, error, online, blocked, images, operations, refresh,
    can: (permission) => memberCan(account.member, permission),
    stock: (productId) => (data ? stockOf(data.stock, productId, [branchId]) : 0),
    save: async (name, payload) => {
      const result = await saveOrQueue(user.id, branchId, name, payload)
      if (result === 'saved') await refresh()
      else void sync()
      return result
    },
  }), [data, error, online, blocked, images, operations, refresh, sync, account.member, branchId, user.id])
  return <ShopContext value={value}>{children}</ShopContext>
}

/** Everything about the open shop. Use only on pages inside Layout, which waits for the data. */
export function useShop() {
  const shop = useContext(ShopContext)
  const account = useAccount()
  if (!shop) throw new Error('useShop must be used inside ShopProvider')
  return {
    ...account, ...shop, business: account.account.business,
    get data() {
      if (!shop.data) throw new Error('Shop data is not loaded')
      return shop.data
    },
    ready: shop.data !== null,
  }
}
