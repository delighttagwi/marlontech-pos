import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { APP_NAME } from '../config'
import { useIsPlatformAdmin } from '../context/platform'
import { useShop } from '../context/shop'
import { licenceState } from '../lib/access'
import { signOut } from '../lib/api'
import { plural } from '../lib/format'
import { useIdleSignOut } from '../lib/idle'
import type { Permission } from '../lib/types'
import { Icon, type IconName } from './Icon'
import { LockScreen } from './LicencePanel'
import { SyncButton } from './SyncButton'

const SECTIONS: [path: string, label: string, icon: IconName, permission?: Permission][] = [
  ['/', 'Dashboard', 'dashboard'],
  ['/pos', 'Point of Sale', 'till'],
  ['/products', 'Products & Inventory', 'box'],
  ['/customers', 'Customers', 'people'],
  ['/suppliers', 'Suppliers & Purchases', 'truck', 'purchases'],
  ['/finance', 'Expenses & Finance', 'cash'],
  ['/reports', 'Reports & Analytics', 'chart', 'reports'],
  ['/staff', 'Employees & Branches', 'badge', 'admin'],
  ['/settings', 'Settings & Licensing', 'settings'],
]

export function Layout() {
  const { ready, user, accounts, account, business, branch, openShop, error, online, blocked, operations, can, refresh } = useShop()
  const platformAdmin = useIsPlatformAdmin()
  const [menu, setMenu] = useState(false)
  const { pathname } = useLocation()
  const licence = licenceState(account.licence)
  const waiting = operations.filter((o) => !o.error).length
  const refused = operations.length - waiting
  useIdleSignOut(business.session_minutes)
  useEffect(() => setMenu(false), [pathname])

  const shops = accounts.flatMap((a) => a.branches.filter((b) => a.openable.includes(b.id))
    .map((b) => ({ id: b.id, label: accounts.length > 1 ? `${a.business.name}: ${b.name}` : b.name })))

  return (
    <div className="app">
      <header>
        <button className="menu-button" aria-label="Menu" aria-expanded={menu} onClick={() => setMenu(!menu)}><Icon name="menu" /></button>
        <img src="/icon.svg" alt={APP_NAME} width="40" height="40" />
        <strong className="grow">{business.name}</strong>
        <SyncButton />
        {shops.length > 1 ? (
          <select aria-label="Open shop" value={branch.id} onChange={(e) => openShop(e.target.value)}>
            {shops.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        ) : <span className="muted">{branch.name}</span>}
      </header>
      <nav aria-label="Main" className={menu ? 'open' : ''}>
        {SECTIONS.filter(([, , , permission]) => !permission || can(permission)).map(([to, label, icon]) => (
          <NavLink key={to} to={to} end={to === '/'}><Icon name={icon} />{label}</NavLink>
        ))}
        {platformAdmin && <NavLink to="/system"><Icon name="cloud" />System administration</NavLink>}
        <div className="who">
          <strong>{account.member.full_name || user.email}</strong>
          <span className="muted">{account.member.role}</span>
          <button className="danger text" onClick={() => {
            const warning = !online ? 'You are offline. If you sign out, nobody can sign in here until there is internet.'
              : waiting > 0 ? `${plural(waiting, 'record')} not sent yet. It stays on this device and is sent when you sign in here again.` : ''
            if (!warning || confirm(`${warning} Sign out?`)) void signOut()
          }}>Sign out</button>
        </div>
      </nav>
      <main>
        {!online && <p className="banner">You are offline. You can keep working. {waiting > 0 && `${plural(waiting, 'record')} will be sent when internet returns.`}</p>}
        {online && waiting > 0 && <p className="banner">Sending {plural(waiting, 'saved record')}…</p>}
        {refused > 0 && <p className="banner warn">{plural(refused, 'offline record')} could not be saved. <NavLink to="/settings">Review</NavLink></p>}
        {online && error && <p className="banner">Could not load the latest data: {error} <button className="text" onClick={refresh}>Try again</button></p>}
        {licence.active && (licence.warn || (licence.trial && can('admin'))) && (
          <p className={`banner ${licence.warn ? 'warn' : ''}`}>{licence.summary}. {can('admin')
            ? <NavLink to="/settings">{licence.trial ? 'Upgrade now' : 'Renew'}</NavLink> : 'Please tell the owner.'}</p>
        )}
        {blocked ? <p className="empty">This device has been blocked by the business owner.</p>
          : !licence.active ? <LockScreen />
            : ready ? <Outlet /> : error ? !online && <p className="empty">This shop is not stored on this device yet. Open it once with internet.</p> : <p className="empty">Loading…</p>}
      </main>
    </div>
  )
}
