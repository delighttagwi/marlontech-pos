import { useCallback, useEffect, useState } from 'react'
import { Modal } from '../components/Modal'
import { PageHead, Table, Tabs } from '../components/ui'
import { APP_NAME } from '../config'
import { useShop } from '../context/shop'
import { useToast } from '../context/toast'
import { loadActivityLog, loadMembers, rpc, type LogEntry } from '../lib/api'
import { useForm } from '../lib/form'
import { dateTime, errorMessage } from '../lib/format'
import { publicUrl } from '../lib/native'
import { PERMISSIONS, type Branch, type Member } from '../lib/types'

const ROLES = {
  cashier: 'Sells, registers customers and runs their own shift. Sees only their own sales.',
  manager: 'Runs the assigned shops: stock, suppliers, expenses, refunds and reports.',
  admin: 'Everything in every shop, including staff and settings.',
}

export function Staff() {
  const { account, business, user } = useShop()
  const notify = useToast()
  const [tab, setTab] = useState<'Employees' | 'Shops' | 'Activity'>('Employees')
  const [members, setMembers] = useState<Member[] | null>(null)
  const [log, setLog] = useState<LogEntry[] | null>(null)
  const [member, setMember] = useState<Member | 'new' | null>(null)
  const [shop, setShop] = useState<Branch | 'new' | null>(null)
  const branchName = (id: string) => account.branches.find((b) => b.id === id)?.name

  const load = useCallback(() => loadMembers(business.id).then(setMembers, (e) => notify(errorMessage(e), 'error')), [business.id, notify])
  useEffect(() => { void load() }, [load])
  useEffect(() => {
    if (tab === 'Activity') loadActivityLog(business.id).then(setLog, (e) => notify(errorMessage(e), 'error'))
  }, [tab, business.id, notify])

  const invite = (m: Member) => `You have been added to ${business.name} on ${APP_NAME} as ${m.role}. Register with ${m.email} here: ${publicUrl}/register?email=${encodeURIComponent(m.email)}`

  return (
    <>
      <PageHead title="Employees & branches">
        <button onClick={() => setShop('new')}>+ Add shop</button>
        <button className="primary" onClick={() => setMember('new')}>+ Add employee</button>
      </PageHead>
      <Tabs tabs={['Employees', 'Shops', 'Activity'] as const} value={tab} onChange={setTab} />
      {tab === 'Employees' && (
        <div className="list">
          {members?.map((m) => (
            <div className="card item wrap" key={m.id}>
              <div className="grow">
                <strong>{m.full_name || m.email} {!m.active && <span className="negative">(disabled)</span>}</strong>
                <span className="muted">{m.full_name && `${m.email} · `}{m.user_id ? 'Has signed in' : 'Has not registered yet'}</span>
                <span>{m.role === 'owner' || m.role === 'admin' ? 'All shops' : m.member_branches?.map((b) => branchName(b.branch_id)).join(', ')}</span>
              </div>
              <span className="role">{m.role}</span>
              {m.role !== 'owner' && m.user_id !== user.id && (
                <div className="buttons">
                  {!m.user_id && <a className="file" target="_blank" rel="noreferrer" href={`https://wa.me/?text=${encodeURIComponent(invite(m))}`}>Invite by WhatsApp</a>}
                  {(m.role !== 'admin' || account.member.role === 'owner') && <button onClick={() => setMember(m)}>Edit</button>}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {tab === 'Shops' && (
        <div className="list">
          {account.branches.map((b) => (
            <div className="card item" key={b.id}>
              <div className="grow"><strong>{b.name} {!b.active && <span className="negative">(closed)</span>}</strong><span className="muted">{[b.address, b.phone].filter(Boolean).join(' · ') || 'No address'}</span></div>
              <button onClick={() => setShop(b)}>Edit</button>
            </div>
          ))}
        </div>
      )}
      {tab === 'Activity' && (log ? <Table section={{
        columns: [{ label: 'Date' }, { label: 'Who' }, { label: 'Action' }, { label: 'Details' }],
        rows: log.map((l) => [dateTime(l.created_at), l.user_name, l.action, l.details]),
      }} /> : <p className="empty">Loading…</p>)}
      {member && <MemberDialog member={member === 'new' ? undefined : member} onClose={() => setMember(null)} onSaved={load} />}
      {shop && <ShopDialog shop={shop === 'new' ? undefined : shop} onClose={() => setShop(null)} />}
    </>
  )
}

function MemberDialog({ member, onClose, onSaved }: { member?: Member; onClose: () => void; onSaved: () => Promise<void> }) {
  const { account, business } = useShop()
  const notify = useToast()
  const [id] = useState(() => member?.id ?? crypto.randomUUID())
  const { form, field } = useForm<{ email: string; full_name: string; role: string }>({ email: member?.email ?? '', full_name: member?.full_name ?? '', role: member?.role ?? 'cashier' })
  const [branches, setBranches] = useState(() => member?.member_branches?.map((b) => b.branch_id) ?? (account.branches.length === 1 ? [account.branches[0].id] : []))
  const [permissions, setPermissions] = useState(member?.permissions ?? [])
  const [active, setActive] = useState(member?.active ?? true)
  const toggle = (list: string[], item: string) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item])
  const role = form.role as keyof typeof ROLES

  return (
    <Modal title={member ? 'Edit employee' : 'Add employee'} submitLabel="Save" onClose={onClose} onSubmit={async () => {
      await rpc('save_member', { p: { ...form, id, business_id: business.id, branches: role === 'admin' ? [] : branches, permissions: role === 'cashier' ? permissions : [], active } })
      notify(member ? 'Employee saved.' : `Saved. ${form.email} can now register and open the shops you assigned.`)
      await onSaved()
    }}>
      <label>Email address<input type="email" required {...field('email')} /></label>
      <label>Name<input {...field('full_name')} /></label>
      <label>Role<select {...field('role')}>
        <option value="cashier">Cashier</option><option value="manager">Manager</option>
        {account.member.role === 'owner' && <option value="admin">Administrator</option>}
      </select></label>
      <p className="muted">{ROLES[role]}</p>
      {role !== 'admin' && (
        <fieldset>
          <legend>Shops this person can open</legend>
          {account.branches.map((b) => <label className="check" key={b.id}><input type="checkbox" checked={branches.includes(b.id)} onChange={() => setBranches(toggle(branches, b.id))} /> {b.name}</label>)}
        </fieldset>
      )}
      {role === 'cashier' && (
        <fieldset>
          <legend>Extra permissions</legend>
          {Object.entries(PERMISSIONS).map(([key, label]) => <label className="check" key={key}><input type="checkbox" checked={permissions.includes(key)} onChange={() => setPermissions(toggle(permissions, key))} /> {label}</label>)}
        </fieldset>
      )}
      {member && <label className="check"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Can sign in to this business</label>}
    </Modal>
  )
}

function ShopDialog({ shop, onClose }: { shop?: Branch; onClose: () => void }) {
  const { business, branch, reloadAccounts } = useShop()
  const notify = useToast()
  const [id] = useState(() => shop?.id ?? crypto.randomUUID())
  const { form, field } = useForm({ name: shop?.name ?? '', address: shop?.address ?? '', phone: shop?.phone ?? '' })
  const [active, setActive] = useState(shop?.active ?? true)
  return (
    <Modal title={shop ? 'Edit shop' : 'Add shop'} submitLabel="Save" onClose={onClose} onSubmit={async () => {
      await rpc('save_branch', { p: { ...form, id, business_id: business.id, active } })
      notify('Shop saved.')
      await reloadAccounts()
    }}>
      <label>Shop name<input required {...field('name')} /></label>
      <label>Address<input {...field('address')} /></label>
      <label>Phone<input type="tel" {...field('phone')} /></label>
      {shop && shop.id !== branch.id && <label className="check"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Open for business</label>}
    </Modal>
  )
}
