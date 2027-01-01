import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { checkPayment, type PaymentStatus, type PesepayKeys } from './pesepay.ts'

/**
 * Asks Pesepay how one of our payments ended and records it. Every route to a paid
 * licence goes through here, and running it twice for the same payment is safe.
 */
export async function settle(admin: SupabaseClient, keys: PesepayKeys, reference: string): Promise<PaymentStatus> {
  const { data: payment, error } = await admin.from('payments')
    .select('amount, currency, status').eq('reference', reference).maybeSingle()
  if (error) throw error
  if (!payment) return 'failed' // not a payment we started
  if (payment.status !== 'pending') return payment.status

  const status = await checkPayment(keys, reference, { amount: Number(payment.amount), currencyCode: payment.currency })
  if (status === 'paid') {
    const { error } = await admin.rpc('activate_payment', { p_reference: reference })
    if (error) throw error
  } else if (status === 'failed') {
    const { error } = await admin.from('payments').update({ status: 'failed' }).eq('reference', reference).eq('status', 'pending')
    if (error) throw error
  }
  return status
}

export interface PaymentResult {
  /** The payment that was asked about, or the person's latest one. */
  payment: { reference: string; status: PaymentStatus; months: number; amount: number; currency: string } | null
  /** True if any of their payments was confirmed by this check. */
  confirmed: boolean
}

/** Checks a person's unfinished payments, then reports one payment. Another payment's success never counts for it. */
export async function paymentResult(
  admin: SupabaseClient, keys: PesepayKeys, userId: string, reference?: string,
): Promise<PaymentResult> {
  const { data: pending, error } = await admin.from('payments').select('reference')
    .eq('user_id', userId).eq('status', 'pending')
    .gte('created_at', new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString())
    .order('created_at', { ascending: false }).limit(5)
  if (error) throw error

  // One unreadable payment must not hide another that went through.
  const results = await Promise.all(pending.map((p) => settle(admin, keys, p.reference).catch((error) => {
    console.error(p.reference, error)
    return 'pending' as const
  })))

  let query = admin.from('payments').select('reference, status, months, amount, currency').eq('user_id', userId)
  if (reference) query = query.eq('reference', reference)
  const { data: payment, error: readError } = await query.order('created_at', { ascending: false }).limit(1).maybeSingle()
  if (readError) throw readError
  return { payment, confirmed: results.includes('paid') }
}
