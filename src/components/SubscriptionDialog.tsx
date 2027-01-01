import { useState } from 'react'
import { APP_NAME, PRO_PRICE } from '../config'
import { useShop } from '../context/shop'
import { useToast } from '../context/toast'
import { checkPayments, startCheckout } from '../lib/api'
import { errorMessage } from '../lib/format'
import { subscriptionState } from '../lib/subscription'
import { supabase } from '../lib/supabase'
import { Modal } from './Modal'

function PaymentButtons() {
  const { refresh } = useShop()
  const notify = useToast()
  const [busy, setBusy] = useState(false)

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    try {
      await action()
    } catch (e) {
      notify(errorMessage(e), 'error')
    }
    setBusy(false)
  }

  return (
    <div className="stack">
      <button type="button" className="primary" disabled={busy} onClick={() => run(startCheckout)}>
        {busy ? 'Please wait…' : `Subscribe — ${PRO_PRICE} / 1 month`}
      </button>
      <button type="button" className="text" disabled={busy} onClick={() => run(async () => {
        const { paid, pending } = await checkPayments()
        if (paid) await refresh()
        notify(paid ? 'Payment confirmed. Pro is active!'
          : pending ? 'Your payment has not been confirmed yet. Try again in a minute.' : 'No payment found.')
      })}>
        I have already paid
      </button>
    </div>
  )
}

export function SubscriptionDialog({ onClose }: { onClose: () => void }) {
  const { user, data } = useShop()
  const state = subscriptionState(data?.subscription ?? null)
  return (
    <Modal title="Subscription" onClose={onClose}>
      <p>{user.email}<br /><strong>{state.summary}</strong></p>
      <ul className="terms">
        <li>New accounts get a free 3-day trial.</li>
        <li>Pro is {PRO_PRICE} USD a month: inventory, batches and orders, sales, and PDF and CSV reports.</li>
        <li>Payment is handled by Pesepay. It does not renew by itself.</li>
      </ul>
      {state.plan !== 'PRO' && <PaymentButtons />}
    </Modal>
  )
}

export function LockScreen() {
  return (
    <section className="lock card">
      <h1>Your access has expired</h1>
      <p>Your trial or subscription to {APP_NAME} has ended. Your data is safe. Subscribe to Pro to continue.</p>
      <PaymentButtons />
      <button className="danger text" onClick={() => supabase.auth.signOut()}>Sign out</button>
    </section>
  )
}
