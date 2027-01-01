import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { hasSavedSession, supabase } from '../lib/supabase'

export interface AppUser {
  id: string
  email: string
}
interface State {
  user: AppUser | null
  loading: boolean
}

const AuthContext = createContext<State>({ user: null, loading: true })
const KEY = 'pos-user'

/**
 * Who signed in on this device. Signing in needs internet once; after that the app opens
 * without it. The server still asks for a real session before it accepts or shows anything.
 */
const savedUser = (): AppUser | null => (hasSavedSession() ? JSON.parse(localStorage.getItem(KEY) ?? 'null') : null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>(() => {
    const user = savedUser()
    return { user, loading: !user }
  })

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_, session) => {
      // Without internet an old session cannot be renewed and arrives here as none, but it is still saved.
      const user = session ? { id: session.user.id, email: session.user.email ?? '' } : savedUser()
      if (user) localStorage.setItem(KEY, JSON.stringify(user))
      else localStorage.removeItem(KEY)
      // Keep the same object when nothing changed, so a token refresh does not reload the shop.
      setState((old) => (!old.loading && old.user?.id === user?.id && old.user?.email === user?.email ? old : { user, loading: false }))
    })
    return () => data.subscription.unsubscribe()
  }, [])

  return <AuthContext value={state}>{children}</AuthContext>
}

export const useAuth = () => useContext(AuthContext)
