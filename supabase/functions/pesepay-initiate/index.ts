import { initiatePayment } from '../_shared/pesepay.ts'
import { pesepayKeys, serve, siteUrl } from '../_shared/server.ts'

// The price lives here, not in the browser, so it cannot be changed by the customer.
const PRICE = { amount: 3, currencyCode: 'USD' }

serve(async (user, admin) => {
  const returnUrl = `${siteUrl()}/payment/return`
  const { referenceNumber, redirectUrl } = await initiatePayment(pesepayKeys(), {
    ...PRICE,
    reason: 'Marlontech Quick POS Pro - 1 month',
    returnUrl,
    resultUrl: returnUrl,
  })

  const { error } = await admin.from('payments').insert({
    reference: referenceNumber,
    user_id: user.id,
    amount: PRICE.amount,
    currency: PRICE.currencyCode,
  })
  if (error) throw error
  return { redirectUrl }
})
