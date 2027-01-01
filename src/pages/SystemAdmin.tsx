import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Modal } from '../components/Modal'
import { PageHead, Table, Tabs, Tile } from '../components/ui'
import { APP_NAME, PLANS } from '../config'
import type { AppUser } from '../context/auth'
import { useIsPlatformAdmin } from '../context/platform'
import { useToast } from '../context/toast'
import { licenceState } from '../lib/access'
import { loadPlatformAdmins, loadPlatformLog, loadPrices, rpc, signOut, type LogEntry, type PlatformAdmin } from '../lib/api'
import { useForm } from '../lib/form'
import { dateTime, errorMessage, money, plural, quantity } from '../lib/format'
import { useIdleSignOut } from '../lib/idle'
import type { Licence } from '../lib/types'

interface BusinessRow {
  id: string
  name: string
  business_type: string
  phone: string
  owner_email: string
  created_at: string
  licence: Licence | null
  shops: number
  staff: number
  devices: number
  last_seen: string | null
  sales: number
  total: number
  to_review: number
}

const TABS = ['Businesses', 'Prices', 'Activity', 'IT administrators'] as const

/** For Marlontech IT administrators: every business in one place. */
export function SystemAdmin({ user }: { user: AppUser }) {
  const admin = useIsPlatformAdmin()
  const [tab, setTab] = useState<(typeof TABS)[number]>('Businesses')
  useIdleSignOut(30)

  return (
    <div className="system">
      <header className="row">
        <img src="/icon.svg" alt="" width="40" height="40" />
        <strong className="grow">{APP_NAME}<span className="muted">{user.email}</span></strong>
        <Link to="/" state={{ business: true }}>My business</Link>
        <button className="danger text" onClick={signOut}>Sign out</button>
      </header>
      {admin ? (
        <main>
          <PageHead title="System administration" />
          <Tabs tabs={TABS} value={tab} onChange={setTab} />
          {tab === 'Businesses' && <Businesses />}
          {tab === 'Prices' && <Prices user={user} />}
          {tab === 'Activity' && <Activity />}
          {tab === 'IT administrators' && <Admins user={user} />}
        </main>
      ) : <p className="empty">This page is for Marlontech IT administrators.</p>}
    </div>
  )
}

/** Loads on opening, and again on request. */
function useLoaded<T>(load: () => Promise<T>) {
  const notify = useToast()
  const [data, setData] = useState<T | null>(null)
  const reload = useCallback(() => load().then(setData, (e) => notify(errorMessage(e), 'error')), [load, notify])
  useEffect(() => { void reload() }, [reload])
  return [data, reload] as const
}

const loadBusinesses = () => rpc<BusinessRow[]>('platform_businesses')

function Businesses() {
  const notify = useToast()
  const [rows, reload] = useLoaded(loadBusinesses)
  const [query, setQuery] = useState('')
  const [show, setShow] = useState<'all' | 'active' | 'inactive'>('all')
  const [renewing, setRenewing] = useState<BusinessRow | null>(null)
  const [watching, setWatching] = useState<BusinessRow | null>(null)
  const { form, field } = useForm({ months: '1' })
  if (!rows) return <p className="empty">Loading…</p>

  const term = query.trim().toLowerCase()
  const active = (b: BusinessRow) => licenceState(b.licence).active
  const shown = rows.filter((b) => `${b.name} ${b.owner_email} ${b.phone} ${b.licence?.activation_key}`.toLowerCase().includes(term)
    && (show === 'all' || active(b) === (show === 'active')))
  const suspend = async (b: BusinessRow) => {
    const suspended = !b.licence?.suspended
    if (suspended && !confirm(`Suspend ${b.name}? Its shops stop selling at once.`)) return
    try {
      await rpc('platform_suspend_licence', { p_business: b.id, p_suspended: suspended })
      await reload()
    } catch (e) {
      notify(errorMessage(e), 'error')
    }
  }

  return (
    <>
      <section className="tiles">
        <Tile label="Businesses" value={quantity(rows.length)} />
        <Tile label="Working licences" value={quantity(rows.filter(active).length)} tone="accent" />
        <Tile label="Shops" value={quantity(rows.reduce((n, b) => n + b.shops, 0))} />
        <Tile label="Sales, 30 days" value={money(rows.reduce((n, b) => n + b.total, 0))} />
      </section>
      <div className="filters">
        <input type="search" aria-label="Search businesses" placeholder="Search name, owner, phone or activation key" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select aria-label="Licence" value={show} onChange={(e) => setShow(e.target.value as typeof show)}>
          <option value="all">All licences</option><option value="active">Working</option><option value="inactive">Expired or suspended</option>
        </select>
        <button onClick={reload}>Refresh</button>
      </div>
      <div className="list">
        {shown.map((b) => (
          <div className="card item wrap" key={b.id}>
            <div className="grow">
              <strong>{b.name}</strong>
              <span className="muted">{[b.business_type, b.owner_email, b.phone].filter(Boolean).join(' · ')}</span>
              <span className="muted">{plural(b.shops, 'shop')} · {b.staff} staff · {plural(b.devices, 'device')} · last used {b.last_seen ? dateTime(b.last_seen) : 'never'}</span>
              <span className="muted">Joined {dateTime(b.created_at)} · <code>{b.licence?.activation_key}</code></span>
              {b.to_review > 0 && <span className="negative">{plural(b.to_review, 'offline sale')} to check</span>}
            </div>
            <div className="end">
              <strong className={active(b) ? '' : 'negative'}>{licenceState(b.licence).summary}</strong>
              <span className="muted">{plural(b.sales, 'sale')}, {money(b.total)} in 30 days</span>
            </div>
            <div className="buttons">
              <button onClick={() => setWatching(b)}>Activity</button>
              <button onClick={() => setRenewing(b)}>Extend licence</button>
              <button className={b.licence?.suspended ? '' : 'danger'} onClick={() => suspend(b)}>{b.licence?.suspended ? 'Lift suspension' : 'Suspend'}</button>
            </div>
          </div>
        ))}
      </div>
      {shown.length === 0 && <p className="empty">No businesses match.</p>}
      {watching && <Modal title={watching.name} onClose={() => setWatching(null)}><Activity business={watching.id} /></Modal>}
      {renewing && (
        <Modal title={`Extend ${renewing.name}`} submitLabel="Extend" onClose={() => setRenewing(null)} onSubmit={async () => {
          await rpc('platform_extend_licence', { p_business: renewing.id, p_months: Number(form.months) })
          notify('Licence extended.')
          await reload()
        }}>
          <p>{licenceState(renewing.licence).summary}. Use this for payments made outside the app, such as cash.</p>
          <label>Months to add<input type="number" min="1" max="36" step="1" required {...field('months')} /></label>
        </Modal>
      )}
    </>
  )
}

const loadPricePage = () => Promise.all([loadPrices(), loadPlatformAdmins()])

/** What a licence costs. Everyone here can see it, and the main administrator can change it. */
function Prices({ user }: { user: AppUser }) {
  const [data, reload] = useLoaded(loadPricePage)
  if (!data) return <p className="empty">Loading…</p>
  const [prices, admins] = data
  const canChange = admins.some((a) => a.is_root && a.email === user.email.toLowerCase())
  return <PriceForm key={JSON.stringify(prices)} prices={prices} canChange={canChange} onSaved={reload} />
}

function PriceForm({ prices, canChange, onSaved }: { prices: Record<number, number>; canChange: boolean; onSaved: () => Promise<void> }) {
  const notify = useToast()
  const [busy, setBusy] = useState(false)
  const { form, field } = useForm<Record<string, string>>(Object.fromEntries(PLANS.map((p) => [p.months, prices[p.months].toFixed(2)])))
  return (
    <form className="card stack" onSubmit={async (e) => {
      e.preventDefault()
      setBusy(true)
      try {
        await rpc('set_licence_prices', { p_prices: Object.fromEntries(PLANS.map((p) => [p.months, Number(form[p.months])])) })
        notify('Prices saved. New payments use them from now on.')
        await onSaved()
      } catch (problem) {
        notify(errorMessage(problem), 'error')
      }
      setBusy(false)
    }}>
      <h2>Licence prices (USD)</h2>
      <p className="muted">{canChange ? 'What businesses pay through Pesepay. Licences already paid for do not change.' : 'Only the main administrator can change these.'}</p>
      <div className="columns">
        {PLANS.map((p) => (
          <label key={p.months}>{p.label}
            <input type="number" inputMode="decimal" min="0.5" max="10000" step="0.01" required disabled={!canChange} {...field(String(p.months))} />
          </label>
        ))}
      </div>
      {canChange && <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save prices'}</button>}
    </form>
  )
}

type ActivityRow = LogEntry & { business: string }

function Activity({ business }: { business?: string }) {
  const load = useCallback(() => rpc<ActivityRow[]>('platform_activity', { p_business: business ?? null }), [business])
  const [rows] = useLoaded(load)
  if (!rows) return <p className="empty">Loading…</p>
  return <Table section={{
    columns: [{ label: 'Date' }, ...(business ? [] : [{ label: 'Business' }]), { label: 'Who' }, { label: 'Action' }, { label: 'Details' }],
    rows: rows.map((r) => [dateTime(r.created_at), ...(business ? [] : [r.business]), r.user_name, r.action, r.details]),
  }} />
}

const loadAdminPage = () => Promise.all([loadPlatformAdmins(), loadPlatformLog()])

function Admins({ user }: { user: AppUser }) {
  const notify = useToast()
  const [data, reload] = useLoaded(loadAdminPage)
  const [adding, setAdding] = useState(false)
  const { form, set, field } = useForm({ email: '', name: '' })
  if (!data) return <p className="empty">Loading…</p>
  const [admins, log] = data

  const remove = async (a: PlatformAdmin) => {
    if (!confirm(`Remove ${a.email} as IT administrator?`)) return
    try {
      await rpc('remove_platform_admin', { p_email: a.email })
      await reload()
    } catch (e) {
      notify(errorMessage(e), 'error')
    }
  }

  return (
    <>
      <div className="row">
        <p className="muted">IT administrators see every business, manage licences, and can add other IT administrators.</p>
        <button className="primary" onClick={() => setAdding(true)}>+ Add IT administrator</button>
      </div>
      <div className="list">
        {admins.map((a) => (
          <div className="card item" key={a.email}>
            <div className="grow"><strong>{a.full_name || a.email}</strong><span className="muted">{a.full_name && `${a.email} · `}{a.is_root ? 'Main administrator' : `Added by ${a.added_by}`}</span></div>
            {!a.is_root && a.email !== user.email.toLowerCase() && <button className="danger" onClick={() => remove(a)}>Remove</button>}
          </div>
        ))}
      </div>
      <h2>What IT administrators did</h2>
      <Table section={{
        columns: [{ label: 'Date' }, { label: 'Who' }, { label: 'Action' }, { label: 'Details' }],
        rows: log.map((l) => [dateTime(l.created_at), l.email, l.action, l.details]),
      }} />
      {adding && (
        <Modal title="Add IT administrator" submitLabel="Add" onClose={() => setAdding(false)} onSubmit={async () => {
          await rpc('add_platform_admin', { p_email: form.email, p_name: form.name })
          notify(`${form.email} can now sign in, or register with that address, as IT administrator.`)
          set({ email: '', name: '' })
          await reload()
        }}>
          <label>Email address<input type="email" required {...field('email')} /></label>
          <label>Name<input {...field('name')} /></label>
        </Modal>
      )}
    </>
  )
}
