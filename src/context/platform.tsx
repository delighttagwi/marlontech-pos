import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { rpc } from '../lib/api'
import { useAuth } from './auth'

const PlatformContext = createContext(false)

/** Knows whether the signed-in person is a Marlontech IT administrator. The database checks again on every call. */
export function PlatformProvider({ children }: { children: ReactNode }) {
  const key = `pos-it-admin:${useAuth().user?.id}`
  const [admin, setAdmin] = useState(() => localStorage.getItem(key) === 'true')
  useEffect(() => {
    rpc<boolean>('is_platform_admin').then((yes) => {
      setAdmin(yes)
      localStorage.setItem(key, String(yes))
    }, () => {}) // offline: keep what was last known
  }, [key])
  return <PlatformContext value={admin}>{children}</PlatformContext>
}

export const useIsPlatformAdmin = () => useContext(PlatformContext)
