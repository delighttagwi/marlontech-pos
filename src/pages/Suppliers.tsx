import { useEffect, useState } from 'react'
import { AccountPayment } from '../components/AccountPayment'
import { Modal } from '../components/Modal'
import { PageHead, Table, Tabs } from '../components/ui'
import { useShop } from '../context/shop'
import { useToast } from '../context/toast'
import { loadSupplierHistory } from '../lib/api'
import { lineTotal } from '../lib/cart'
import { useForm } from '../lib/form'
import { dateTime, errorMessage, money, quantity } from '../lib/format'
import { METHODS, type MoneyEntry, type Purchase, type Supplier } from '../lib/types'

type Dialog = { kind: 'edit'; supplier?: Supplier } | { kind: 'pay' | 'history'; supplier: Supplier } | { kind: 'purchase' }

export function Suppliers() {
  const { data } = useShop()
  const [tab, setTab] = useState<'Suppliers' | 'Purchases'>('Suppliers')
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const close = () => setDialog(null)

  return (
    <>
      <PageHead title="Suppliers & purchases" hint={`You owe: ${money(data.suppliers.reduce((n, s) => n + Math.max(0, s.balance), 0))}`}>
        <button onClick={() => setDialog({ kind: 'edit' })}>+ Add supplier</button>
        <button className="primary" disabled={data.products.length === 0} onClick={() => setDialog({ kind: 'purchase' })}>+ Record purchase</button>
      </PageHead>
      <Tabs tabs={['Suppliers', 'Purchases'] as const} value={tab} onChange={setTab} />
      <div className="list">
        {tab === 'Suppliers' ? data.suppliers.map((s) => (
          <div className="card item wrap" key={s.id}>
            <div className="grow"><strong>{s.name}</strong><span className="muted">{[s.phone, s.email, s.address].filter(Boolean).join(' · ') || 'No contact details'}</span></div>
            <div className="end"><span className="muted">You owe</span><strong className={s.balance > 0 ? 'negative' : ''}>{money(s.balance)}</strong></div>
            <div className="buttons">
              <button onClick={() => setDialog({ kind: 'history', supplier: s })}>History</button>
              <button onClick={() => setDialog({ kind: 'pay', supplier: s })}>Pay</button>
              <button onClick={() => setDialog({ kind: 'edit', supplier: s })}>Edit</button>
            </div>
          </div>
        )) : data.purchases.map((p) => (
          <div className="card item" key={p.id}>
            <div className="grow">
              <strong>{p.supplier_name || 'No supplier'} {p.reference && <span className="muted">{p.reference}</span>}</strong>
              <span>{p.purchase_items.map((i) => `${quantity(i.quantity)} × ${i.product_name} at ${money(i.unit_cost)}`).join(', ')}</span>
              <span className="muted">{dateTime(p.created_at)}{p.notes && ` · ${p.notes}`}</span>
            </div>
            <strong>{money(p.total)}</strong>
          </div>
        ))}
      </div>
      {tab === 'Suppliers' && data.suppliers.length === 0 && <p className="empty">No suppliers yet.</p>}
      {tab === 'Purchases' && data.purchases.length === 0 && <p className="empty">No purchases in the last 31 days. Older ones are in each supplier's history.</p>}
      {dialog?.kind === 'edit' && <SupplierDialog supplier={dialog.supplier} onClose={close} />}
      {dialog?.kind === 'pay' && <AccountPayment kind="supplier_payment" party={dialog.supplier} onClose={close} />}
      {dialog?.kind === 'history' && <SupplierHistory supplier={dialog.supplier} onClose={close} />}
      {dialog?.kind === 'purchase' && <PurchaseDialog onClose={close} />}
    </>
  )
}

function SupplierDialog({ supplier, onClose }: { supplier?: Supplier; onClose: () => void }) {
  const { business, save } = useShop()
  const notify = useToast()
  const [id] = useState(() => supplier?.id ?? crypto.randomUUID())
  const { form, field } = useForm({ name: supplier?.name ?? '', phone: supplier?.phone ?? '', email: supplier?.email ?? '', address: supplier?.address ?? '' })
  return (
    <Modal title={supplier ? 'Edit supplier' : 'Add supplier'} submitLabel="Save" onClose={onClose} onSubmit={async () => {
      const result = await save('save_supplier', { ...form, id, business_id: business.id })
      notify(result === 'saved' ? 'Supplier saved.' : 'Saved on this device. It will be sent when internet returns.')
    }}>
      <label>Name<input required {...field('name')} /></label>
      <label>Phone<input type="tel" {...field('phone')} /></label>
      <label>Email<input type="email" {...field('email')} /></label>
      <label>Address<input {...field('address')} /></label>
    </Modal>
  )
}

function SupplierHistory({ supplier, onClose }: { supplier: Supplier; onClose: () => void }) {
  const [history, setHistory] = useState<{ purchases: Purchase[]; money: MoneyEntry[] } | null>(null)
  const [error, setError] = useState('')
  useEffect(() => { loadSupplierHistory(supplier.id).then(setHistory, (e) => setError(errorMessage(e))) }, [supplier.id])
  const rows = history && [
    ...history.purchases.map((p) => ({ at: p.created_at, text: `Purchase ${p.reference}`, amount: p.total })),
    ...history.money.map((m) => ({ at: m.created_at, text: `Payment, ${METHODS[m.method]}`, amount: -m.amount_usd })),
  ].sort((a, b) => b.at.localeCompare(a.at))
  return (
    <Modal title={supplier.name} onClose={onClose}>
      {error ? <p className="error">{error}</p> : !rows ? <p>Loading…</p> : <Table section={{
        columns: [{ label: 'Date' }, { label: 'Entry' }, { label: 'Amount', kind: 'money' }], rows: rows.map((r) => [dateTime(r.at), r.text, r.amount]),
      }} />}
      <p className="total">You owe: {money(supplier.balance)}</p>
    </Modal>
  )
}

function PurchaseDialog({ onClose }: { onClose: () => void }) {
  const { data, branch, save } = useShop()
  const notify = useToast()
  const [id] = useState(() => crypto.randomUUID()) // Same id on a retry, so stock is never added twice.
  const newRow = () => ({ product_id: data.products[0].id, quantity: '1', unit_cost: String(data.products[0].cost_price ?? 0) })
  const [rows, setRows] = useState(() => [newRow()])
  const [paid, setPaid] = useState<string | null>(null) // null = the full amount
  const { form, field } = useForm({ supplier_id: '', reference: '', notes: '', method: 'cash' })
  const change = (index: number, changes: Partial<(typeof rows)[0]>) => setRows(rows.map((r, i) => (i === index ? { ...r, ...changes } : r)))
  const total = rows.reduce((n, r) => n + lineTotal(Number(r.quantity), Number(r.unit_cost)), 0)

  return (
    <Modal title="Record purchase" submitLabel="Add to stock" onClose={onClose} onSubmit={async () => {
      const paidNow = paid === null ? Math.round(total * 100) / 100 : Number(paid)
      if (paidNow - total > 0.004) throw new Error('The amount paid is more than the total.')
      if (total - paidNow > 0.004 && !form.supplier_id) throw new Error('Choose a supplier, or pay the full amount.')
      const result = await save('record_purchase', {
        ...form, id, branch_id: branch.id, supplier_id: form.supplier_id || null, paid: paidNow,
        items: rows.map((r) => ({ product_id: r.product_id, quantity: Number(r.quantity), unit_cost: Number(r.unit_cost) })),
      })
      notify(result === 'saved' ? `Purchase recorded. Stock added to ${branch.name}.` : 'Saved on this device. It will be sent when internet returns.')
    }}>
      <div className="columns">
        <label>Supplier<select {...field('supplier_id')}><option value="">None</option>{data.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <label>Invoice or batch number<input {...field('reference')} /></label>
      </div>
      {rows.map((r, i) => (
        <fieldset key={i}>
          <label>Product<select value={r.product_id} onChange={(e) => {
            const product = data.products.find((p) => p.id === e.target.value)!
            change(i, { product_id: product.id, unit_cost: String(product.cost_price ?? 0) })
          }}>{data.products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <div className="columns">
            <label>Quantity<input type="number" min="0.001" step="any" required value={r.quantity} onChange={(e) => change(i, { quantity: e.target.value })} /></label>
            <label>Cost each ($)<input type="number" min="0" step="0.01" required value={r.unit_cost} onChange={(e) => change(i, { unit_cost: e.target.value })} /></label>
          </div>
          {rows.length > 1 && <button type="button" className="danger text" onClick={() => setRows(rows.filter((_, j) => j !== i))}>Remove</button>}
        </fieldset>
      ))}
      <button type="button" onClick={() => setRows([...rows, newRow()])}>+ Another product</button>
      <p className="total">Total: {money(total)}</p>
      <div className="columns">
        <label>Paid now ($)<input type="number" min="0" step="0.01" value={paid ?? total.toFixed(2)} onChange={(e) => setPaid(e.target.value)} /></label>
        <label>Paid with<select {...field('method')}>{Object.entries(METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      </div>
      {paid !== null && total - Number(paid) > 0.004 && <p className="muted">{money(total - Number(paid))} is added to what you owe the supplier.</p>}
      <label>Notes<input {...field('notes')} /></label>
    </Modal>
  )
}
