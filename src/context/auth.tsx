import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { supabase } from '../lib/supabase'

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

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ user: null, loading: true })

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      let user: AppUser | null = null
      if (session) {
        user = { id: session.user.id, email: session.user.email ?? '' }
        localStorage.setItem(KEY, JSON.stringify(user))
      } else if (event === 'SIGNED_OUT') {
        localStorage.removeItem(KEY)
      } else if (!navigator.onLine) {
        // A session cannot be renewed without internet. Let the till keep selling on
        // this device; the server still asks for a real session before accepting anything.
        user = JSON.parse(localStorage.getItem(KEY) ?? 'null')
      }
      // Keep the same object when nothing changed, so a token refresh does not reload the shop.
      setState((old) => (!old.loading && old.user?.id === user?.id && old.user?.email === user?.email ? old : { user, loading: false }))
    })
    return () => data.subscription.unsubscribe()
  }, [])

  return <AuthContext value={state}>{children}</AuthContext>
}

export const useAuth = () => useContext(AuthContext)
