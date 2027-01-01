import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useShop } from '../context/shop'
import { checkPayments } from '../lib/api'

const ATTEMPTS = 5

/** Pesepay sends the customer back here. The server decides whether they paid, not this URL. */
export function PaymentReturn() {
  const { refresh } = useShop()
  const [result, setResult] = useState<'checking' | 'paid' | 'pending' | 'failed'>('checking')

  useEffect(() => {
    let cancelled = false
    const run = async () => {
      for (let attempt = 1; attempt <= ATTEMPTS && !cancelled; attempt++) {
        const status = await checkPayments().catch(() => ({ paid: false, pending: true }))
        if (cancelled) return
        if (status.paid) {
          await refresh()
          return setResult('paid')
        }
        if (!status.pending) return setResult('failed')
        await new Promise((resolve) => setTimeout(resolve, 3000))
      }
      if (!cancelled) setResult('pending')
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [refresh])

  const text = {
    checking: ['Checking your payment…', 'This can take a few seconds.'],
    paid: ['Payment confirmed', 'Pro is active for the next month.'],
    pending: ['Payment not confirmed yet', 'If you paid, open Subscription in a few minutes and choose "I have already paid".'],
    failed: ['No completed payment found', 'If you have paid, your subscription on the home page may already be active. Otherwise you can try again.'],
  }[result]

  return (
    <main className="auth">
      <section className="card" aria-live="polite">
        <h1>{text[0]}</h1>
        <p>{text[1]}</p>
        {result !== 'checking' && <Link to="/" replace>Go to the app</Link>}
      </section>
    </main>
  )
}
