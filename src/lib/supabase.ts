import { createClient } from '@supabase/supabase-js'

// The NEXT_PUBLIC names are what the Supabase dashboard offers to copy.
const env = import.meta.env as Record<string, string | undefined>
const url = env.VITE_SUPABASE_URL ?? env.NEXT_PUBLIC_SUPABASE_URL
const key = env.VITE_SUPABASE_ANON_KEY ?? env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY

export const isConfigured = Boolean(url && key && !url.includes('YOUR-PROJECT'))

// The placeholder is never contacted: main.tsx shows setup steps when unconfigured.
export const supabase = createClient(isConfigured ? url! : 'http://localhost', isConfigured ? key! : 'unconfigured')
