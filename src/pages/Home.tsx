import { useState } from 'react'
import { Icon } from '../components/Icon'
import { Modal } from '../components/Modal'
import { SubscriptionDialog } from '../components/SubscriptionDialog'
import { useShopData } from '../context/shop'
import { useToast } from '../context/toast'
import { changePassword } from '../lib/api'
import { money } from '../lib/format'
import { subscriptionState } from '../lib/subscription'
import { supabase } from '../lib/supabase'

export function Home() {
  const { user, data, online, refresh } = useShopData()
  const notify = useToast()
  const [dialog, setDialog] = useState<'password' | 'subscription' | null>(null)
  const [syncing, setSyncing] = useState(false)

  const sync = async () => {
    setSyncing(true)
    const ok = await refresh()
    setSyncing(false)
    notify(ok ? 'Everything is up to date.' : 'Could not refresh. Check your connection.', ok ? 'info' : 'error')
  }

  const tiles = [
    ['box', 'Total products', data.products.length.toLocaleString('en-US')],
    ['stock', 'Stock items', data.products.reduce((n, p) => n + p.stock_quantity, 0).toLocaleString('en-US')],
    ['batch', 'Batches', data.batches.length.toLocaleString('en-US')],
    ['cash', 'Sales revenue', money(data.sales.reduce((n, s) => n + s.total_price, 0))],
  ] as const

  return (
    <>
      <h1>Business overview</h1>
      <p className="muted">Signed in as {user.email}</p>
      <section className="card row">
        <div>
          <strong>Syncing across devices</strong>
          <p className="accent">{online ? 'Cloud connected' : 'Offline'}</p>
        </div>
        <button onClick={sync} disabled={syncing || !online}>{syncing ? 'Syncing…' : 'Sync now'}</button>
      </section>
      <section className="tiles">
        {tiles.map(([icon, label, value]) => (
          <div className="card tile" key={label}>
            <span className="tile-icon"><Icon name={icon} /></span>
            <span className="muted">{label}</span>
            <strong>{value}</strong>
          </div>
        ))}
      </section>
      <section className="card row">
        <div>
          <strong>Subscription</strong>
          <p className="accent">{subscriptionState(data.subscription).summary}</p>
        </div>
        <button onClick={() => setDialog('subscription')}>Manage</button>
      </section>
      <div className="account">
        <button onClick={() => setDialog('password')}>Change password</button>
        <button className="danger text" onClick={() => supabase.auth.signOut()}>Sign out</button>
      </div>
      {dialog === 'subscription' && <SubscriptionDialog onClose={() => setDialog(null)} />}
      {dialog === 'password' && <PasswordDialog email={user.email!} onClose={() => setDialog(null)} />}
    </>
  )
}

function PasswordDialog({ email, onClose }: { email: string; onClose: () => void }) {
  const notify = useToast()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')

  return (
    <Modal title="Change password" submitLabel="Update password" onClose={onClose} onSubmit={async () => {
      if (next !== confirm) throw new Error('New passwords do not match.')
      await changePassword(email, current, next)
      notify('Password updated.')
    }}>
      <label>Current password
        <input type="password" required autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
      </label>
      <label>New password
        <input type="password" required minLength={6} autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
      </label>
      <label>Confirm new password
        <input type="password" required autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
      </label>
    </Modal>
  )
}
