import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const isConfigured = Boolean(url && key && !url.includes('YOUR-PROJECT'))

// The placeholder is never contacted: main.tsx shows setup steps when unconfigured.
export const supabase = createClient(isConfigured ? url! : 'http://localhost', isConfigured ? key! : 'unconfigured')
