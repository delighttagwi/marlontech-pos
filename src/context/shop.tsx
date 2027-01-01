import type { User } from '@supabase/supabase-js'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { loadShop, signedImageUrls } from '../lib/api'
import { errorMessage } from '../lib/format'
import { supabase } from '../lib/supabase'
import type { ShopData } from '../lib/types'

const TABLES = ['products', 'batches', 'purchase_orders', 'sales', 'expenses', 'subscriptions']

interface Shop {
  user: User
  data: ShopData | null
  error: string | null
  online: boolean
  images: Record<string, string>
  /** Reloads everything. Resolves to false if it failed. */
  refresh: () => Promise<boolean>
}

const ShopContext = createContext<Shop | null>(null)

export function ShopProvider({ user, children }: { user: User; children: ReactNode }) {
  const [data, setData] = useState<ShopData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [online, setOnline] = useState(navigator.onLine)
  const [images, setImages] = useState<Record<string, string>>({})
  const latest = useRef(0)

  const refresh = useCallback(async () => {
    const request = ++latest.current
    try {
      const next = await loadShop()
      // A slower, older request must not overwrite newer data.
      if (request === latest.current) {
        setData(next)
        setError(null)
      }
      return true
    } catch (e) {
      if (request === latest.current) setError(errorMessage(e))
      return false
    }
  }, [])

  // Load once, then reload whenever this account changes on any device.
  useEffect(() => {
    let timer: number | undefined
    const reloadSoon = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(refresh, 300)
    }
    void refresh()

    const channel = supabase.channel(`shop-${user.id}`)
    for (const table of TABLES) {
      channel.on('postgres_changes', { event: '*', schema: 'public', table, filter: `user_id=eq.${user.id}` }, reloadSoon)
    }
    channel.subscribe()

    const onOnline = () => {
      setOnline(true)
      reloadSoon()
    }
    const onOffline = () => setOnline(false)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
      void supabase.removeChannel(channel)
    }
  }, [user.id, refresh])

  // Photos are private, so each needs a temporary signed link.
  useEffect(() => {
    const missing = (data?.products ?? []).flatMap((p) => (p.image_path && !images[p.image_path] ? [p.image_path] : []))
    if (missing.length === 0) return
    let cancelled = false
    signedImageUrls(missing)
      .then((urls) => {
        if (!cancelled && Object.keys(urls).length > 0) setImages((current) => ({ ...current, ...urls }))
      })
      .catch((e) => console.error('Could not load product photos', e))
    return () => {
      cancelled = true
    }
  }, [data, images])

  const value = useMemo(
    () => ({ user, data, error, online, images, refresh }),
    [user, data, error, online, images, refresh],
  )
  return <ShopContext value={value}>{children}</ShopContext>
}

export function useShop() {
  const shop = useContext(ShopContext)
  if (!shop) throw new Error('useShop must be used inside ShopProvider')
  return shop
}

/** For pages inside Layout, which only renders them once data has loaded. */
export function useShopData() {
  const shop = useShop()
  if (!shop.data) throw new Error('Shop data is not loaded')
  return { ...shop, data: shop.data }
}
