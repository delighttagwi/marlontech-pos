import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { rpc } from '../lib/api'

const PlatformContext = createContext(false)

/** Knows whether the signed-in person is a Marlontech IT administrator. The database checks again on every call. */
export function PlatformProvider({ children }: { children: ReactNode }) {
  const [admin, setAdmin] = useState(false)
  useEffect(() => { rpc<boolean>('is_platform_admin').then(setAdmin, () => {}) }, [])
  return <PlatformContext value={admin}>{children}</PlatformContext>
}

export const useIsPlatformAdmin = () => useContext(PlatformContext)
