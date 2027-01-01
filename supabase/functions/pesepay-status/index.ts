import { checkPayment } from '../_shared/pesepay.ts'
import { pesepayKeys, serve } from '../_shared/server.ts'

// Asks Pesepay about the user's unfinished payments and activates Pro for any
// that are confirmed. The browser's word is never taken for it.
serve(async (user, admin) => {
  const { data: pending, error } = await admin
    .from('payments')
    .select('reference')
    .eq('user_id', user.id)
    .eq('status', 'pending')
    .gte('created_at', new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString())
    .order('created_at', { ascending: false })
    .limit(5)
  if (error) throw error

  let paid = false
  let stillPending = false
  for (const { reference } of pending) {
    // One unreadable payment must not hide another that went through.
    const status = await checkPayment(pesepayKeys(), reference).catch((error) => {
      console.error(reference, error)
      return 'pending' as const
    })
    if (status === 'paid') {
      const { error } = await admin.rpc('activate_payment', { p_reference: reference })
      if (error) throw error
      paid = true
    } else if (status === 'failed') {
      const { error } = await admin.from('payments').update({ status: 'failed' }).eq('reference', reference)
      if (error) throw error
    } else {
      stillPending = true
    }
  }
  return { paid, pending: stillPending }
})
