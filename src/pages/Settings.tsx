import { useEffect, useState } from 'react'
import { LicencePanel } from '../components/LicencePanel'
import { Modal } from '../components/Modal'
import { SyncButton } from '../components/SyncButton'
import { PageHead } from '../components/ui'
import { APP_NAME, COMPANY } from '../config'
import { useShop } from '../context/shop'
import { useToast } from '../context/toast'
import { changePassword, deviceId, loadDevices, rpc, send, type Device } from '../lib/api'
import { useForm } from '../lib/form'
import { dateTime, errorMessage, plural } from '../lib/format'
import { removeOperation, saveOperation, type Operation } from '../lib/offline'

const OPERATIONS: Record<Operation['name'], string> = {
  record_sale: 'Sale', record_money: 'Payment or expense', save_customer: 'Customer', save_product: 'Product', adjust_stock: 'Stock count',
  transfer_stock: 'Stock sent to another shop', save_supplier: 'Supplier', record_purchase: 'Purchase',
}

export function Settings() {
  const { can, user } = useShop()
  const [password, setPassword] = useState(false)
  return (
    <>
      <PageHead title="Settings & licensing" />
      <SyncCard />
      <Refused />
      {can('admin') && <><LicencePanel /><BusinessForm /><Devices /></>}
      <section className="card row">
        <div><strong>Your account</strong><p className="muted">{user.email}</p></div>
        <button onClick={() => setPassword(true)}>Change password</button>
      </section>
      <p className="muted">{APP_NAME}, powered by <a href={COMPANY.website}>{COMPANY.name}</a>. WhatsApp {COMPANY.whatsapp}</p>
      {password && <PasswordDialog email={user.email} onClose={() => setPassword(false)} />}
    </>
  )
}

function SyncCard() {
  const { operations, syncedAt } = useShop()
  const waiting = operations.filter((o) => !o.error).length
  return (
    <section className="card row wrap">
      <div><h2>Sync</h2>
        <p className="muted">{waiting > 0 ? `${plural(waiting, 'record')} waiting to be sent. ` : 'Nothing is waiting to be sent. '}
          {syncedAt ? `Last synced ${dateTime(syncedAt)}.` : 'Not synced yet.'} It also happens by itself whenever there is internet.</p></div>
      <SyncButton className="primary" />
    </section>
  )
}

/** Offline work the server refused. Nothing is dropped unless someone chooses to. */
function Refused() {
  const { operations, refresh } = useShop()
  const refused = operations.filter((o) => o.error)
  if (refused.length === 0) return null
  return (
    <section className="card">
      <h2>Offline records that could not be saved</h2>
      {refused.map((o) => (
        <div className="item order wrap" key={o.id}>
          <div className="grow"><strong>{OPERATIONS[o.name]}</strong><span className="muted">{dateTime(o.createdAt)}</span><span className="negative">{o.error}</span></div>
          <div className="buttons">
            <button onClick={async () => {
              try {
                await send(o)
                await removeOperation(o.id)
                await refresh()
              } catch (e) {
                await saveOperation({ ...o, error: errorMessage(e) })
              }
            }}>Try again</button>
            <button className="danger" onClick={() => { if (confirm('Delete this record for good?')) void removeOperation(o.id) }}>Delete</button>
          </div>
        </div>
      ))}
    </section>
  )
}

function BusinessForm() {
  const { business, reloadAccounts } = useShop()
  const notify = useToast()
  const [busy, setBusy] = useState(false)
  const { form, field } = useForm({
    name: business.name, business_type: business.business_type, phone: business.phone, address: business.address,
    receipt_footer: business.receipt_footer, zig_rate: String(business.zig_rate), vat_rate: String(business.vat_rate),
    vat_mode: business.vat_inclusive ? 'inclusive' : 'exclusive', loyalty_rate: String(business.loyalty_rate), session_minutes: String(business.session_minutes),
  })
  return (
    <form className="card stack" onSubmit={async (e) => {
      e.preventDefault()
      setBusy(true)
      try {
        await rpc('save_business', { p: {
          ...form, id: business.id, vat_inclusive: form.vat_mode === 'inclusive', zig_rate: Number(form.zig_rate), vat_rate: Number(form.vat_rate),
          loyalty_rate: Number(form.loyalty_rate), session_minutes: Number(form.session_minutes),
        } })
        await reloadAccounts()
        notify('Settings saved.')
      } catch (problem) {
        notify(errorMessage(problem), 'error')
      }
      setBusy(false)
    }}>
      <h2>Business</h2>
      <div className="columns">
        <label>Name<input required {...field('name')} /></label>
        <label>Type<input {...field('business_type')} /></label>
        <label>Phone<input {...field('phone')} /></label>
        <label>Address<input {...field('address')} /></label>
      </div>
      <label>Message on receipts<input {...field('receipt_footer')} /></label>
      <h2>Currency and tax</h2>
      <div className="columns">
        <label>ZiG for 1 USD (0 = do not use ZiG)<input type="number" min="0" step="0.0001" required {...field('zig_rate')} /></label>
        <label>VAT rate %<input type="number" min="0" max="100" step="0.01" required {...field('vat_rate')} /></label>
        <label>Prices<select {...field('vat_mode')}><option value="inclusive">Already include VAT</option><option value="exclusive">VAT is added at the till</option></select></label>
      </div>
      <h2>Other</h2>
      <div className="columns">
        <label>Loyalty points for each $1<input type="number" min="0" step="0.01" required {...field('loyalty_rate')} /></label>
        <label>Sign out after minutes without use<input type="number" min="5" max="720" required {...field('session_minutes')} /></label>
      </div>
      <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save settings'}</button>
    </form>
  )
}

function Devices() {
  const { business } = useShop()
  const notify = useToast()
  const [devices, setDevices] = useState<Device[]>([])
  const load = () => loadDevices(business.id).then(setDevices, () => {})
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void load() }, [business.id])
  return (
    <section className="card">
      <h2>Devices</h2>
      <p className="muted">Blocking hides the app on that device. To stop a person, disable them under Employees.</p>
      {devices.map((d) => (
        <div className="item order" key={d.id}>
          <div className="grow"><strong>{d.name}{d.id === deviceId() && ' (this one)'}</strong><span className="muted">{d.last_email} · {dateTime(d.last_seen)}</span></div>
          {d.id !== deviceId() && <button onClick={() => rpc('set_device_blocked', { p_id: d.id, p_business: business.id, p_blocked: !d.blocked }).then(load).catch((e) => notify(errorMessage(e), 'error'))}>{d.blocked ? 'Allow' : 'Block'}</button>}
        </div>
      ))}
    </section>
  )
}

function PasswordDialog({ email, onClose }: { email: string; onClose: () => void }) {
  const notify = useToast()
  const { form, field } = useForm({ current: '', next: '', confirm: '' })
  return (
    <Modal title="Change password" submitLabel="Update password" onClose={onClose} onSubmit={async () => {
      if (form.next !== form.confirm) throw new Error('New passwords do not match.')
      await changePassword(email, form.current, form.next)
      notify('Password updated.')
    }}>
      <label>Current password<input type="password" required autoComplete="current-password" {...field('current')} /></label>
      <label>New password<input type="password" required minLength={6} autoComplete="new-password" {...field('next')} /></label>
      <label>Confirm new password<input type="password" required autoComplete="new-password" {...field('confirm')} /></label>
    </Modal>
  )
}
