import { useEffect, useState } from 'react'
import { AccountPayment } from '../components/AccountPayment'
import { Modal } from '../components/Modal'
import { PageHead, Table } from '../components/ui'
import { useShop } from '../context/shop'
import { useToast } from '../context/toast'
import { loadStatement } from '../lib/api'
import { useForm } from '../lib/form'
import { printPage } from '../lib/native'
import { dateTime, errorMessage, money, quantity, receiptNumber } from '../lib/format'
import type { Customer, MoneyEntry, Sale } from '../lib/types'

type Dialog = { kind: 'edit'; customer?: Customer } | { kind: 'pay' | 'statement'; customer: Customer }

export function Customers() {
  const { data } = useShop()
  const [query, setQuery] = useState('')
  const [owing, setOwing] = useState(false)
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const close = () => setDialog(null)
  const term = query.trim().toLowerCase()
  const customers = data.customers.filter((c) => `${c.name} ${c.phone} ${c.email}`.toLowerCase().includes(term) && (!owing || c.balance > 0))

  return (
    <>
      <PageHead title="Customers" hint={`Owed to you: ${money(data.customers.reduce((n, c) => n + Math.max(0, c.balance), 0))}`}>
        <button aria-pressed={owing} onClick={() => setOwing(!owing)}>Only those who owe</button>
        <button className="primary" onClick={() => setDialog({ kind: 'edit' })}>+ Add customer</button>
      </PageHead>
      <input type="search" aria-label="Search customers" placeholder="Search name or phone" value={query} onChange={(e) => setQuery(e.target.value)} />
      <div className="list">
        {customers.slice(0, 200).map((c) => (
          <div className="card item wrap" key={c.id}>
            <div className="grow">
              <strong>{c.name}</strong>
              <span className="muted">{[c.phone, c.email].filter(Boolean).join(' · ') || 'No contact details'}</span>
              <span className="muted">{quantity(c.points)} loyalty points · credit limit {money(c.credit_limit)}</span>
            </div>
            <div className="end"><span className="muted">{c.balance < 0 ? 'In credit' : 'Owes'}</span><strong className={c.balance > 0 ? 'negative' : ''}>{money(Math.abs(c.balance))}</strong></div>
            <div className="buttons">
              <button onClick={() => setDialog({ kind: 'statement', customer: c })}>Statement</button>
              <button onClick={() => setDialog({ kind: 'pay', customer: c })}>Payment</button>
              <button onClick={() => setDialog({ kind: 'edit', customer: c })}>Edit</button>
            </div>
          </div>
        ))}
      </div>
      {customers.length > 200 && <p className="muted">Showing 200 of {customers.length}. Search to narrow the list.</p>}
      {customers.length === 0 && <p className="empty">{term || owing ? 'No customers match.' : 'No customers yet.'}</p>}
      {dialog?.kind === 'edit' && <CustomerDialog customer={dialog.customer} onClose={close} />}
      {dialog?.kind === 'pay' && <AccountPayment kind="customer_payment" party={dialog.customer} onClose={close} />}
      {dialog?.kind === 'statement' && <Statement customer={dialog.customer} onClose={close} />}
    </>
  )
}

export function CustomerDialog({ customer, onClose, onSaved }: { customer?: Customer; onClose: () => void; onSaved?: (id: string) => void }) {
  const { business, can, save } = useShop()
  const notify = useToast()
  const [id] = useState(() => customer?.id ?? crypto.randomUUID())
  const { form, field } = useForm({
    name: customer?.name ?? '', phone: customer?.phone ?? '', email: customer?.email ?? '', address: customer?.address ?? '',
    credit_limit: String(customer?.credit_limit ?? 0),
  })
  return (
    <Modal title={customer ? 'Edit customer' : 'Add customer'} submitLabel="Save" onClose={onClose} onSubmit={async () => {
      await save('save_customer', { ...form, id, business_id: business.id, credit_limit: Number(form.credit_limit) })
      notify('Customer saved.')
      onSaved?.(id)
    }}>
      <label>Name<input required {...field('name')} /></label>
      <label>Phone<input type="tel" {...field('phone')} /></label>
      <label>Email<input type="email" {...field('email')} /></label>
      <label>Address<input {...field('address')} /></label>
      {can('finance') && <label>Credit limit ($)<input type="number" min="0" step="0.01" {...field('credit_limit')} /></label>}
    </Modal>
  )
}

function Statement({ customer, onClose }: { customer: Customer; onClose: () => void }) {
  const { business, can } = useShop()
  const [history, setHistory] = useState<{ sales: Sale[]; money: MoneyEntry[] } | null>(null)
  const [error, setError] = useState('')
  useEffect(() => { loadStatement(customer.id).then(setHistory, (e) => setError(errorMessage(e))) }, [customer.id])
  const rows = history && [
    ...history.sales.map((s) => ({ at: s.created_at, text: `Sale ${receiptNumber(s.id)}${s.status === 'refunded' ? ' (refunded)' : ''}`, total: s.total, account: s.status === 'refunded' ? 0 : s.credit })),
    ...history.money.map((m) => ({ at: m.created_at, text: 'Payment received', total: m.amount_usd, account: -m.amount_usd })),
  ].sort((a, b) => b.at.localeCompare(a.at))

  return (
    <Modal title={`Statement: ${customer.name}`} onClose={onClose}>
      <div className="receipt wide">
        <p><strong>{business.name}</strong><br />Statement for {customer.name}<br />{dateTime(new Date().toISOString())}</p>
        {error ? <p className="error">{error}</p> : !rows ? <p>Loading…</p> : <Table section={{
          columns: [{ label: 'Date' }, { label: 'Entry' }, { label: 'Amount', kind: 'money' }, { label: 'On account', kind: 'money' }],
          rows: rows.map((r) => [dateTime(r.at), r.text, r.total, r.account]),
        }} />}
        <p className="total">Balance owed: {money(customer.balance)}</p>
      </div>
      {!can('reports') && <p className="muted">Only entries you recorded are listed. The balance is complete.</p>}
      <button type="button" onClick={printPage}>Print</button>
    </Modal>
  )
}
