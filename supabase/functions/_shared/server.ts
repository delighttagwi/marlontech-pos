import { createClient, type SupabaseClient, type User } from 'npm:@supabase/supabase-js@2'
import type { PesepayKeys } from './pesepay.ts'

export function env(name: string): string {
  const value = Deno.env.get(name)
  if (!value) throw new Error(`Missing secret: ${name}`)
  return value
}

/** Where the Android app's own pages load from. It has no public address, so payments return through pesepay-return. */
export const ANDROID_APP = 'https://localhost'

/**
 * The address of the app. SITE_URL may list several, separated by commas: customers go back to
 * the one they came from, and anything not on the list gets the first.
 */
function siteUrl(request: Request): string {
  if (request.headers.get('Origin') === ANDROID_APP) return ANDROID_APP
  const sites = env('SITE_URL').split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean)
  return sites.find((s) => s === request.headers.get('Origin')) ?? sites[0]
}

// Anything other than an explicit "live" uses the sandbox, where no money moves.
export const pesepayKeys = (): PesepayKeys => ({
  mode: Deno.env.get('PESEPAY_MODE') === 'live' ? 'live' : 'test',
  integrationKey: env('PESEPAY_INTEGRATION_KEY'),
  encryptionKey: env('PESEPAY_ENCRYPTION_KEY'),
})

/** Handles CORS and sign-in, then runs the handler with an admin database client. */
export function serve(handler: (user: User, admin: SupabaseClient, body: Record<string, unknown>, site: string) => Promise<unknown>) {
  Deno.serve(async (request) => {
    const site = siteUrl(request)
    const headers = {
      'Access-Control-Allow-Origin': site,
      'Vary': 'Origin',
      'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
      'Content-Type': 'application/json',
    }
    if (request.method === 'OPTIONS') return new Response('ok', { headers })

    try {
      const admin = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
        auth: { persistSession: false },
      })
      const token = (request.headers.get('Authorization') ?? '').replace('Bearer ', '')
      const { data } = await admin.auth.getUser(token)
      if (!data.user) return new Response(JSON.stringify({ error: 'Please sign in.' }), { status: 401, headers })
      const body = await request.json().catch(() => ({}))
      return new Response(JSON.stringify(await handler(data.user, admin, body ?? {}, site)), { headers })
    } catch (error) {
      console.error(error)
      return new Response(JSON.stringify({ error: 'The payment service is unavailable. Please try again.' }), {
        status: 502,
        headers,
      })
    }
  })
}
