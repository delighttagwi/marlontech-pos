import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { checkPayments, currentCheckout, type PaymentCheck } from '../lib/api'
import { money, plural } from '../lib/format'

const ATTEMPTS = 5

/** Pesepay sends the customer back here. The server decides whether this payment went through, not this URL. */
export function PaymentReturn() {
  const [checking, setChecking] = useState(true)
  const [payment, setPayment] = useState<PaymentCheck['payment']>(null)

  useEffect(() => {
    let cancelled = false
    const run = async () => {
      for (let attempt = 1; attempt <= ATTEMPTS && !cancelled; attempt++) {
        const check = await checkPayments(currentCheckout()).catch(() => null)
        if (cancelled) return
        if (check) setPayment(check.payment)
        if (check?.payment && check.payment.status !== 'pending') break
        if (attempt < ATTEMPTS) await new Promise((resolve) => setTimeout(resolve, 3000))
      }
      if (!cancelled) setChecking(false)
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [])

  const what = payment && `${money(payment.amount)} for ${plural(payment.months, 'month')}`
  const [title, text] = checking ? ['Checking your payment…', 'This can take a few seconds. Please keep this page open.']
    : payment?.status === 'paid' ? ['Payment confirmed', `${what}. Your licence is active.`]
      : payment?.status === 'failed' ? ['Payment failed', `Your payment of ${what} did not go through, so your licence was not changed.`]
        : ['Payment not confirmed yet', 'If you paid, open Settings & Licensing in a few minutes and choose "I have already paid".']

  return (
    <main className="auth">
      <section className="card" aria-live="polite">
        <h1 className={!checking && payment?.status === 'failed' ? 'negative' : undefined}>{title}</h1>
        <p>{text}</p>
        {!checking && (
          <div className="buttons">
            {payment?.status === 'paid' ? <Link className="file primary" to="/" replace>Go to the app</Link> : <>
              <Link className="file primary" to="/settings" replace>{payment?.status === 'failed' ? 'Try again' : 'Settings & Licensing'}</Link>
              <Link className="file" to="/" replace>Go to the app</Link>
            </>}
          </div>
        )}
      </section>
    </main>
  )
}
