import { useShop } from '../context/shop'
import { useToast } from '../context/toast'
import { operationsOf } from '../lib/offline'
import { plural } from '../lib/format'
import { Icon } from './Icon'

/** Sends what is waiting on this device and fetches the latest from the server. */
export function SyncButton({ className = '' }: { className?: string }) {
  const { user, online, error, operations, syncing, syncNow } = useShop()
  const notify = useToast()
  const waiting = operations.filter((o) => !o.error).length
  const label = syncing ? 'Syncing…' : waiting > 0 ? `Sync, ${waiting} waiting` : 'Sync'
  return (
    <button type="button" className={`sync ${online && !error ? '' : 'off'} ${syncing ? 'busy' : ''} ${className}`} aria-label={label} title={label} disabled={syncing} onClick={async () => {
      const done = await syncNow()
      const left = await operationsOf(user.id)
      const refused = left.filter((o) => o.error).length
      const unsent = left.length - refused
      if (!done || unsent > 0) notify(`No connection to the server. ${unsent > 0 ? `${plural(unsent, 'record')} safe on this device. ` : ''}The app will try again by itself.`, 'error')
      else if (refused > 0) notify(`Synced, but ${plural(refused, 'record')} could not be saved. See Settings.`, 'error')
      else notify('Synced. This device and the server match.')
    }}>
      <Icon name="sync" /><span className="sync-label">{syncing ? 'Syncing…' : 'Sync'}</span>{waiting > 0 && <span className="count">{waiting}</span>}
    </button>
  )
}
