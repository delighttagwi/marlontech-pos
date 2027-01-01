import { useState } from 'react'
import { Modal } from '../components/Modal'
import { ProductImage } from '../components/ProductImage'
import { ProductPicker } from '../components/ProductPicker'
import { useShopData } from '../context/shop'
import { useToast } from '../context/toast'
import { recordSale } from '../lib/api'
import { dateTime, money } from '../lib/format'

const PAGE = 100

export function Sales() {
  const { data } = useShopData()
  const notify = useToast()
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const [recording, setRecording] = useState(false)
  const term = query.trim().toLowerCase()
  const sales = data.sales.filter((s) => `${s.product_name} ${s.customer_name}`.toLowerCase().includes(term))

  return (
    <>
      <div className="page-head">
        <div><h1>Sales &amp; revenue</h1><p className="muted">Recording a sale deducts stock automatically.</p></div>
        <button className="primary" onClick={() =>
          data.products.length ? setRecording(true) : notify('Create a product first.', 'error')}>+ Record sale</button>
      </div>
      <input type="search" aria-label="Search sales" placeholder="Search by product or customer" value={query}
        onChange={(e) => { setQuery(e.target.value); setLimit(PAGE) }} />
      <div className="list">
        {sales.slice(0, limit).map((s) => (
          <div className="card item" key={s.id}>
            <ProductImage productId={s.product_id} />
            <div className="grow">
              <strong>{s.product_name}</strong>
              <span className="muted">Customer: {s.customer_name}</span>
              <span className="muted">{dateTime(s.created_at)}</span>
            </div>
            <div className="end">
              <strong className="accent">{money(s.total_price)}</strong>
              <span className="muted">{s.quantity} × {money(s.unit_price)}</span>
            </div>
          </div>
        ))}
      </div>
      {sales.length > limit && <button onClick={() => setLimit(limit + PAGE)}>Show more</button>}
      {sales.length === 0 && <p className="empty">{term ? 'No sales match your search.' : 'No sales recorded yet.'}</p>}
      {recording && <SaleDialog onClose={() => setRecording(false)} />}
    </>
  )
}

function SaleDialog({ onClose }: { onClose: () => void }) {
  const { data, refresh } = useShopData()
  const notify = useToast()
  const [id] = useState(() => crypto.randomUUID()) // Same id on a retry, so a sale is never recorded twice.
  const [productId, setProductId] = useState(data.products[0].id)
  const [quantity, setQuantity] = useState('1')
  const [price, setPrice] = useState(String(data.products[0].selling_price))
  const [customer, setCustomer] = useState('')
  const product = data.products.find((p) => p.id === productId) ?? data.products[0]

  return (
    <Modal title="Record sale" submitLabel="Record sale" onClose={onClose} onSubmit={async () => {
      const count = Number(quantity)
      if (count > product.stock_quantity) throw new Error(`Insufficient stock. Available: ${product.stock_quantity}`)
      await recordSale(id, product.id, count, Number(price), customer)
      notify(`Sale recorded. ${count} deducted from stock.`)
      await refresh()
    }}>
      <ProductPicker products={data.products} selected={product} onSelect={(p) => {
        setProductId(p.id)
        setPrice(String(p.selling_price))
      }} />
      <div className="columns">
        <label>Quantity
          <input type="number" inputMode="numeric" min="1" step="1" required value={quantity} onChange={(e) => setQuantity(e.target.value)} />
        </label>
        <label>Unit price ($)
          <input type="number" inputMode="decimal" min="0" step="0.01" required value={price} onChange={(e) => setPrice(e.target.value)} />
        </label>
      </div>
      <label>Customer<input placeholder="Walk-in" value={customer} onChange={(e) => setCustomer(e.target.value)} /></label>
      <p className="total">Total: {money(Number(quantity) * Number(price))}</p>
    </Modal>
  )
}
