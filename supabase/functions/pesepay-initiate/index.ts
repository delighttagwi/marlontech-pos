import { initiatePayment } from '../_shared/pesepay.ts'
import { PLAN_CURRENCY, PLANS } from '../_shared/plans.ts'
import { ANDROID_APP, env, pesepayKeys, serve } from '../_shared/server.ts'

// The browser names a package; the price is looked up in the database, so it cannot be changed by the customer.
serve(async (user, admin, body, site) => {
  const plan = PLANS.find((p) => p.months === body.months)
  if (!plan || typeof body.businessId !== 'string') throw new Error('Unknown licence package.')
  const { data: member, error: memberError } = await admin.from('members').select('id')
    .eq('business_id', body.businessId).eq('user_id', user.id).eq('active', true).in('role', ['owner', 'admin']).maybeSingle()
  if (memberError) throw memberError
  if (!member) throw new Error('Only the owner or an administrator can renew the licence.')

  const { data: current, error: priceError } = await admin.from('licence_prices').select('price').eq('months', plan.months).single()
  if (priceError) throw priceError
  const price = Number(current.price)

  const keys = pesepayKeys()
  if (keys.mode === 'live' && !site.startsWith('https://')) throw new Error('SITE_URL must be the public https address for live payments.')

  const { referenceNumber, redirectUrl } = await initiatePayment(keys, {
    amount: price,
    currencyCode: PLAN_CURRENCY,
    reason: `Marlontech Quick POS licence - ${plan.label}`,
    // where the browser goes
    returnUrl: site === ANDROID_APP ? `${env('SUPABASE_URL')}/functions/v1/pesepay-return` : `${site}/payment/return`,
    resultUrl: `${env('SUPABASE_URL')}/functions/v1/pesepay-callback`, // where Pesepay reports the result
  })

  const { error } = await admin.from('payments').insert({
    reference: referenceNumber,
    business_id: body.businessId,
    user_id: user.id,
    months: plan.months,
    amount: price,
    currency: PLAN_CURRENCY,
  })
  if (error) throw error
  return { redirectUrl, reference: referenceNumber }
})
