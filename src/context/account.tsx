import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { loadAccounts, signOut } from '../lib/api'
import { errorMessage } from '../lib/format'
import { readCache, writeCache } from '../lib/offline'
import type { Account, Branch } from '../lib/types'
import { ChooseShop } from '../pages/ChooseShop'
import { CreateBusiness } from '../pages/CreateBusiness'
import type { AppUser } from './auth'
import { useIsPlatformAdmin } from './platform'

interface Value {
  user: AppUser
  accounts: Account[]
  account: Account
  branch: Branch
  openShop: (branchId: string | null) => void
  reloadAccounts: () => Promise<void>
}

const AccountContext = createContext<Value | null>(null)

/** Finds the person's businesses, then the shop to open. New people create their business first. */
export function AccountProvider({ user, children }: { user: AppUser; children: ReactNode }) {
  const [accounts, setAccounts] = useState<Account[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const platformAdmin = useIsPlatformAdmin()
  const { state } = useLocation()
  const shopKey = `pos-shop:${user.id}`
  const [chosen, setChosen] = useState(() => localStorage.getItem(shopKey))

  const reloadAccounts = useCallback(async () => {
    const cacheKey = `accounts:${user.id}`
    try {
      const next = await loadAccounts(user.id)
      setAccounts(next)
      setError(null)
      await writeCache(cacheKey, next)
    } catch (e) {
      const cached = await readCache<Account[]>(cacheKey)
      setAccounts((current) => current ?? cached ?? null)
      setError(errorMessage(e))
    }
  }, [user.id])

  useEffect(() => {
    // Open from this device's copy at once; the server's answer replaces it.
    void readCache<Account[]>(`accounts:${user.id}`).then((cached) => { if (cached?.length) setAccounts((current) => current ?? cached) })
    void reloadAccounts()
    window.addEventListener('online', reloadAccounts)
    return () => window.removeEventListener('online', reloadAccounts)
  }, [reloadAccounts, user.id])

  const openShop = useCallback((branchId: string | null) => {
    if (branchId) localStorage.setItem(shopKey, branchId)
    else localStorage.removeItem(shopKey)
    setChosen(branchId)
  }, [shopKey])

  const shops = useMemo(() => (accounts ?? []).flatMap((account) =>
    account.branches.filter((b) => account.openable.includes(b.id)).map((branch) => ({ account, branch }))), [accounts])
  const open = shops.find((s) => s.branch.id === chosen) ?? (shops.length === 1 ? shops[0] : undefined)

  const value = useMemo(
    () => (open && accounts ? { user, accounts, ...open, openShop, reloadAccounts } : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [user, accounts, open?.branch, open?.account, openShop, reloadAccounts],
  )

  if (!accounts) {
    return (
      <main className="auth">
        {error ? (
          <>
            <p className="error">{error}</p>
            <button className="primary" onClick={reloadAccounts}>Try again</button>
            <button className="text" onClick={signOut}>Sign out</button>
          </>
        ) : <p className="empty">Loading…</p>}
      </main>
    )
  }
  // IT administrators need no business of their own, unless they ask for one.
  if (accounts.length === 0 && platformAdmin && !state?.business) return <Navigate to="/system" replace />
  if (accounts.length === 0) return <CreateBusiness user={user} onDone={reloadAccounts} />
  if (!value) return <ChooseShop user={user} shops={shops} accounts={accounts} onOpen={openShop} onReload={reloadAccounts} />
  return <AccountContext value={value}>{children}</AccountContext>
}

export function useAccount() {
  const value = useContext(AccountContext)
  if (!value) throw new Error('useAccount must be used inside AccountProvider')
  return value
}
