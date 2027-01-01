import { createClient } from 'npm:@supabase/supabase-js@2'
import { env, pesepayKeys } from '../_shared/server.ts'
import { settle } from '../_shared/settle.ts'

// Pesepay calls this when a payment ends, and a schedule calls it every 5 minutes to
// catch results that never arrived. Anyone can call it, so nothing in the request is
// believed: a reference only says which of our own payments to ask Pesepay about.
Deno.serve(async (request) => {
  const admin = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } })
  const body = await request.json().catch(() => null)

  const work = async () => {
    const references = new Set<string>()
    if (typeof body?.referenceNumber === 'string') references.add(body.referenceNumber)
    const { data, error } = await admin.rpc('claim_unfinished_payments')
    if (error) console.error(error)
    for (const reference of data ?? []) references.add(reference)
    for (const reference of references) {
      // One unreadable payment must not stop the others.
      await settle(admin, pesepayKeys(), reference).catch((error) => console.error(reference, error))
    }
  }

  // Answer first: Pesepay does not wait long, and never tries again.
  // deno-lint-ignore no-explicit-any
  ;(globalThis as any).EdgeRuntime.waitUntil(work())
  return new Response('OK')
})
