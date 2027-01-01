import { NavLink, Outlet } from 'react-router-dom'
import { APP_NAME, APP_TAGLINE } from '../config'
import { useShop } from '../context/shop'
import { subscriptionState } from '../lib/subscription'
import { Icon } from './Icon'
import { LockScreen } from './SubscriptionDialog'

const TABS = [['/', 'Home'], ['/products', 'Products'], ['/batches', 'Batches'], ['/sales', 'Sales'], ['/stats', 'Stats']]

export function Layout() {
  const { data, error, online, refresh } = useShop()
  const locked = data !== null && !subscriptionState(data.subscription).active

  return (
    <div className="app">
      <header>
        <img src="/icon.svg" alt="" width="52" height="52" />
        <div>
          <strong>{APP_NAME}</strong>
          <span>{APP_TAGLINE}</span>
        </div>
        <span className={`cloud ${online && !error ? '' : 'off'}`} title={online && !error ? 'Connected' : 'Not connected'}>
          <Icon name="cloud" />
        </span>
      </header>
      {!locked && (
        <nav aria-label="Main">
          {TABS.map(([to, label]) => <NavLink key={to} to={to} end={to === '/'}>{label}</NavLink>)}
        </nav>
      )}
      {!online && <p className="banner">You are offline. Changes can be saved once you reconnect.</p>}
      {online && error && (
        <p className="banner">Could not load the latest data: {error} <button className="text" onClick={refresh}>Try again</button></p>
      )}
      <main>{data ? locked ? <LockScreen /> : <Outlet /> : !error && <p className="empty">Loading…</p>}</main>
    </div>
  )
}
