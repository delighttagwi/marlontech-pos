import { useState } from 'react'
import { Modal } from '../components/Modal'
import { ProductImage } from '../components/ProductImage'
import { ProductPicker } from '../components/ProductPicker'
import { useShopData } from '../context/shop'
import { useToast } from '../context/toast'
import { addBatch, recordPurchaseOrder } from '../lib/api'
import { dateTime, money, plural } from '../lib/format'

export function Batches() {
  const { data } = useShopData()
  const notify = useToast()
  const [dialog, setDialog] = useState<'batch' | 'order' | null>(null)

  const addOrder = () => {
    if (!data.batches.length) {
      notify('Create a batch first.')
      setDialog('batch')
    } else if (!data.products.length) notify('Create a product first, in the Products tab.', 'error')
    else setDialog('order')
  }

  return (
    <>
      <div className="page-head">
        <div><h1>Batches &amp; orders</h1><p className="muted">Purchase orders add to your stock.</p></div>
        <div className="buttons">
          <button onClick={() => setDialog('batch')}>Create batch</button>
          <button className="primary" onClick={addOrder}>+ Purchase order</button>
        </div>
      </div>
      <div className="list">
        {data.batches.map((b) => {
          const orders = data.purchaseOrders.filter((p) => p.batch_id === b.id)
          return (
            <section className="card" key={b.id}>
              <div className="row">
                <div>
                  <h2>{b.batch_name || b.batch_code}</h2>
                  <span className="muted">Code: {b.batch_code}</span>
                </div>
                <span className="muted">{dateTime(b.created_at)}</span>
              </div>
              <p className="muted">Supplier: {b.supplier_name || 'N/A'}{b.notes && <><br />Notes: {b.notes}</>}</p>
              {orders.map((p) => (
                <div className="item order" key={p.id}>
                  <ProductImage productId={p.product_id} />
                  <div className="grow">
                    <strong>{p.product_name}</strong>
                    <span className="muted">+{plural(p.quantity, 'unit')} at {money(p.unit_cost)}</span>
                  </div>
                  <strong>{money(p.total_cost)}</strong>
                </div>
              ))}
              {orders.length === 0 && <p className="muted">No purchase orders in this batch yet.</p>}
            </section>
          )
        })}
      </div>
      {data.batches.length === 0 && <p className="empty">No batches yet. Create a batch, then add purchase orders.</p>}
      {dialog === 'batch' && <BatchDialog onClose={() => setDialog(null)} />}
      {dialog === 'order' && <OrderDialog onClose={() => setDialog(null)} />}
    </>
  )
}

function BatchDialog({ onClose }: { onClose: () => void }) {
  const { refresh } = useShopData()
  const notify = useToast()
  const [name, setName] = useState('')
  const [code, setCode] = useState(() => `BATCH-${Math.floor(Date.now() / 1000)}`)
  const [supplier, setSupplier] = useState('')
  const [notes, setNotes] = useState('')

  return (
    <Modal title="Create batch" submitLabel="Create batch" onClose={onClose} onSubmit={async () => {
      if (!code.trim()) throw new Error('Batch code is required.')
      await addBatch({
        batch_name: name.trim() || code.trim(), batch_code: code.trim(), supplier_name: supplier.trim(), notes: notes.trim(),
      })
      notify('Batch created. Now add purchase orders.')
      await refresh()
    }}>
      <label>Batch name<input value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label>Batch code<input required value={code} onChange={(e) => setCode(e.target.value)} /></label>
      <label>Supplier<input value={supplier} onChange={(e) => setSupplier(e.target.value)} /></label>
      <label>Notes<textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
    </Modal>
  )
}

function OrderDialog({ onClose }: { onClose: () => void }) {
  const { data, refresh } = useShopData()
  const notify = useToast()
  const [id] = useState(() => crypto.randomUUID()) // Same id on a retry, so stock is never added twice.
  const [batchId, setBatchId] = useState(data.batches[0].id)
  const [productId, setProductId] = useState(data.products[0].id)
  const [quantity, setQuantity] = useState('1')
  const [cost, setCost] = useState(String(data.products[0].cost_price))
  const product = data.products.find((p) => p.id === productId) ?? data.products[0]

  return (
    <Modal title="Add purchase order" submitLabel="Add to stock" onClose={onClose} onSubmit={async () => {
      await recordPurchaseOrder(id, batchId, product.id, Number(quantity), Number(cost))
      notify(`Stock updated: +${quantity} ${product.name}.`)
      await refresh()
    }}>
      <label>Batch
        <select value={batchId} onChange={(e) => setBatchId(e.target.value)}>
          {data.batches.map((b) => <option key={b.id} value={b.id}>{b.batch_name || b.batch_code}</option>)}
        </select>
      </label>
      <ProductPicker products={data.products} selected={product} onSelect={(p) => {
        setProductId(p.id)
        setCost(String(p.cost_price))
      }} />
      <div className="columns">
        <label>Quantity
          <input type="number" inputMode="numeric" min="1" step="1" required value={quantity} onChange={(e) => setQuantity(e.target.value)} />
        </label>
        <label>Unit cost ($)
          <input type="number" inputMode="decimal" min="0" step="0.01" required value={cost} onChange={(e) => setCost(e.target.value)} />
        </label>
      </div>
      <p className="total">Total cost: {money(Number(quantity) * Number(cost))}</p>
    </Modal>
  )
}
