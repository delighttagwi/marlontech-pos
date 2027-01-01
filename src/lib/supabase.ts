import { createClient } from '@supabase/supabase-js'

// The NEXT_PUBLIC names are what the Supabase dashboard offers to copy.
const env = import.meta.env as Record<string, string | undefined>
const url = env.VITE_SUPABASE_URL ?? env.NEXT_PUBLIC_SUPABASE_URL
const key = env.VITE_SUPABASE_ANON_KEY ?? env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY

export const isConfigured = Boolean(url && key && !url.includes('YOUR-PROJECT'))

// The placeholder is never contacted: main.tsx shows setup steps when unconfigured.
const address = isConfigured ? url! : 'http://localhost'
/** Where the session is kept on this device. This is also the library's own default name. */
const SESSION_KEY = `sb-${new URL(address).hostname.split('.')[0]}-auth-token`
export const supabase = createClient(address, isConfigured ? key! : 'unconfigured', { auth: { storageKey: SESSION_KEY } })

/** True once someone has signed in here, until they sign out or the server ends their session. */
export const hasSavedSession = () => localStorage.getItem(SESSION_KEY) !== null
