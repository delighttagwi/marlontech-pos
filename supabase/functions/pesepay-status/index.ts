import { pesepayKeys, serve } from '../_shared/server.ts'
import { paymentResult } from '../_shared/settle.ts'

// Tells the signed-in person how a payment ended: the one they name, or their latest.
serve((user, admin, body) =>
  paymentResult(admin, pesepayKeys(), user.id, typeof body.reference === 'string' ? body.reference : undefined))
