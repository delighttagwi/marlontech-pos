import { useEffect, useRef, useState } from 'react'
import { Modal } from '../components/Modal'
import { ProductImage } from '../components/ProductImage'
import { ReceiptDialog } from '../components/Receipt'
import { canScan, Scanner } from '../components/Scanner'
import { Tabs } from '../components/ui'
import { useShop } from '../context/shop'
import { useToast } from '../context/toast'
import { fromUsd, lineTotal, settle, totals, type CartLine } from '../lib/cart'
import { cash, money, quantity } from '../lib/format'
import type { SalePayload } from '../lib/pending'
import { METHODS, type Currency, type Method, type Payment, type Product, type Sale } from '../lib/types'
import { CustomerDialog } from './Customers'
import { SalesHistory } from './SalesHistory'

const SHOWN = 60

export function PointOfSale() {
  const [tab, setTab] = useState<'Sell' | 'Sales & refunds'>('Sell')
  return (
    <>
      <Tabs tabs={['Sell', 'Sales & refunds'] as const} value={tab} onChange={setTab} />
      {tab === 'Sell' ? <Till /> : <SalesHistory />}
    </>
  )
}

function Till() {
  const { data, branch, business, can, stock } = useShop()
  const notify = useToast()
  const storageKey = `pos-cart:${branch.id}`
  const [lines, setLines] = useState<CartLine[]>(() => JSON.parse(sessionStorage.getItem(storageKey) ?? '[]'))
  const [discount, setDiscount] = useState('')
  const [query, setQuery] = useState('')
  const [dialog, setDialog] = useState<'pay' | 'scan' | null>(null)
  const [receipt, setReceipt] = useState<{ sale: Sale; change?: string } | null>(null)
  const search = useRef<HTMLInputElement>(null)
  useEffect(() => sessionStorage.setItem(storageKey, JSON.stringify(lines)), [lines, storageKey])

  const term = query.trim().toLowerCase()
  const matches = data.products.filter((p) => `${p.name} ${p.category} ${p.code} ${p.barcode}`.toLowerCase().includes(term))
  const sums = totals(lines, Number(discount) || 0, business)

  const add = (p: Product) => {
    const inCart = lines.find((l) => l.product_id === p.id)
    if (stock(p.id) < (inCart?.quantity ?? 0) + 1) notify(`Only ${quantity(Math.max(0, stock(p.id)))} of ${p.name} in stock.`, 'error')
    else if (inCart) change(p.id, { quantity: inCart.quantity + 1 })
    else setLines([...lines, { product_id: p.id, name: p.name, quantity: 1, unit_price: p.selling_price, taxable: p.taxable }])
  }
  const change = (id: string, changes: Partial<CartLine>) => setLines(lines.map((l) => (l.product_id === id ? { ...l, ...changes } : l)))

  /** A scanner types the code and presses Enter. */
  const enter = (code: string) => {
    const text = code.trim().toLowerCase()
    if (!text) return
    const product = data.products.find((p) => p.barcode.toLowerCase() === text || p.code.toLowerCase() === text)
      ?? (text === term && matches.length === 1 ? matches[0] : undefined)
    if (product) {
      add(product)
      setQuery('')
    } else notify(`No product matches "${code.trim()}".`, 'error')
  }

  const pay = () => {
    const short = lines.find((l) => l.quantity > stock(l.product_id))
    if (lines.some((l) => !(l.quantity > 0))) notify('Every item needs a quantity.', 'error')
    else if (short) notify(`Only ${quantity(stock(short.product_id))} of ${short.name} in stock.`, 'error')
    else if (sums.total < 0) notify('The discount is more than the total.', 'error')
    else setDialog('pay')
  }

  return (
    <div className="till">
      <section className="stack">
        <div className="row">
          <input ref={search} type="search" autoFocus aria-label="Find a product" placeholder="Scan a barcode or type a name" value={query}
            onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') enter(query) }} />
          {canScan && <button onClick={() => setDialog('scan')}>Camera</button>}
        </div>
        <div className="catalogue">
          {matches.slice(0, SHOWN).map((p) => (
            <button key={p.id} className="card" disabled={stock(p.id) <= 0} onClick={() => add(p)}>
              <ProductImage product={p} />
              <strong>{p.name}</strong>
              <span className="accent">{money(p.selling_price)}</span>
              <span className="muted">{stock(p.id) > 0 ? `${quantity(stock(p.id))} in stock` : 'Out of stock'}</span>
            </button>
          ))}
        </div>
        {matches.length > SHOWN && <p className="muted">Showing {SHOWN} of {matches.length}. Type to narrow the list.</p>}
        {matches.length === 0 && <p className="empty">{term ? 'No products match.' : 'No products yet. Add them under Products & Inventory.'}</p>}
        {lines.length > 0 && (
          <button className="primary to-basket" onClick={() => document.getElementById('basket')?.scrollIntoView({ behavior: 'smooth' })}>
            View basket ({lines.length}) · {money(sums.total)}
          </button>
        )}
      </section>

      <section className="card basket" id="basket">
        <div className="row"><h2>Basket</h2>{lines.length > 0 && <button className="danger text" onClick={() => setLines([])}>Clear</button>}</div>
        {lines.map((l) => (
          <div className="line" key={l.product_id}>
            <strong>{l.name}</strong>
            <span>{money(lineTotal(l.quantity, l.unit_price))}</span>
            <div className="buttons">
              <input type="number" aria-label={`Quantity of ${l.name}`} min="0.001" step="any" value={l.quantity || ''}
                onChange={(e) => change(l.product_id, { quantity: Number(e.target.value) })} />
              ×
              {can('discount')
                ? <input type="number" aria-label={`Price of ${l.name}`} min="0" step="0.01" value={l.unit_price}
                    onChange={(e) => change(l.product_id, { unit_price: Number(e.target.value) })} />
                : money(l.unit_price)}
            </div>
            <button className="danger text" aria-label={`Remove ${l.name}`} onClick={() => setLines(lines.filter((x) => x !== l))}>Remove</button>
          </div>
        ))}
        {lines.length === 0 && <p className="empty">Scan or tap a product.</p>}
        {can('discount') && lines.length > 0 && (
          <label>Discount ($)<input type="number" min="0" step="0.01" value={discount} onChange={(e) => setDiscount(e.target.value)} /></label>
        )}
        <div className="sums">
          <span>Subtotal</span><span>{money(sums.subtotal)}</span>
          {sums.discount > 0 && <><span>Discount</span><span>-{money(sums.discount)}</span></>}
          {sums.vat > 0 && <><span>VAT {business.vat_rate}%{business.vat_inclusive ? ' (included)' : ''}</span><span>{money(sums.vat)}</span></>}
          <strong>Total</strong><strong className="accent">{money(sums.total)}</strong>
          {business.zig_rate > 0 && <><span className="muted">In ZiG</span><span className="muted">{cash(fromUsd(sums.total, 'ZiG', business.zig_rate), 'ZiG')}</span></>}
        </div>
        <button className="primary" disabled={lines.length === 0} onClick={pay}>Pay {money(sums.total)}</button>
      </section>

      {dialog === 'scan' && <Scanner onClose={() => setDialog(null)} onScan={(code) => { setDialog(null); enter(code) }} />}
      {dialog === 'pay' && (
        <PayDialog lines={lines} sums={sums} onClose={() => setDialog(null)} onPaid={(sale, due) => {
          setLines([])
          setDiscount('')
          setReceipt({ sale, change: due })
        }} />
      )}
      {receipt && <ReceiptDialog {...receipt} onClose={() => { setReceipt(null); search.current?.focus() }} />}
    </div>
  )
}

interface PayProps {
  lines: CartLine[]
  sums: ReturnType<typeof totals>
  onClose: () => void
  onPaid: (sale: Sale, change?: string) => void
}

function PayDialog({ lines, sums, onClose, onPaid }: PayProps) {
  const { data, account, business, branch, user, save } = useShop()
  const notify = useToast()
  const [id] = useState(() => crypto.randomUUID()) // Same id on a retry, so a sale is never recorded twice.
  const [customerId, setCustomerId] = useState('')
  const [newCustomer, setNewCustomer] = useState(false)
  const [rows, setRows] = useState<{ method: Method; currency: Currency; amount: string }[]>([{ method: 'cash', currency: 'USD', amount: sums.total.toFixed(2) }])
  const rate = business.zig_rate
  const customer = data.customers.find((c) => c.id === customerId)
  const change = (index: number, changes: Partial<(typeof rows)[0]>) => setRows(rows.map((r, i) => (i === index ? { ...r, ...changes } : r)))

  const tendered: Payment[] = rows.map((r) => ({ ...r, amount: Number(r.amount) || 0 }))
  let result: ReturnType<typeof settle> | null = null
  let problem = ''
  try {
    result = settle(sums.total, tendered, rate)
  } catch (e) {
    problem = (e as Error).message
  }

  return (
    <>
      <Modal title={`Pay ${money(sums.total)}`} submitLabel="Complete sale" onClose={onClose} onSubmit={async () => {
        if (!result) throw new Error(problem)
        if (result.credit > 0 && !customer) throw new Error(`Still to pay: ${money(result.credit)}. Choose a customer to sell on credit.`)
        const payload: SalePayload = {
          id, branch_id: branch.id, customer_id: customer?.id ?? null, discount: sums.discount,
          items: lines.map(({ product_id, quantity, unit_price }) => ({ product_id, quantity, unit_price })), payments: result.payments,
          zig_rate: rate, vat_rate: business.vat_rate, vat_inclusive: business.vat_inclusive,
        }
        const saved = await save('record_sale', { ...payload })
        notify(saved === 'saved' ? 'Sale recorded.' : 'Sale saved on this device. It will be sent when internet returns.')
        onPaid({
          ...sums, id, branch_id: branch.id, customer_id: customer?.id ?? null, customer_name: customer?.name ?? 'Walk-in',
          vat_rate: business.vat_rate, credit: result.credit, status: 'completed', refund_reason: '', review_note: '',
          cashier_name: account.member.full_name || user.email, created_at: new Date().toISOString(), sale_costs: null,
          sale_items: lines.map((l) => ({ ...l, product_name: l.name, total: lineTotal(l.quantity, l.unit_price) })),
          sale_payments: result.payments.map((p) => ({ ...p, amount_usd: 0 })),
        }, result.change ? cash(result.change.amount, result.change.currency) : undefined)
      }}>
        {rows.map((r, i) => (
          <div className="payment" key={i}>
            <label>Paid with<select value={r.method} onChange={(e) => change(i, { method: e.target.value as Method })}>
              {Object.entries(METHODS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select></label>
            {rate > 0 && (
              <label>Currency<select value={r.currency} onChange={(e) => {
                const currency = e.target.value as Currency
                const usd = r.currency === 'USD' ? Number(r.amount) : Number(r.amount) / rate
                change(i, { currency, amount: fromUsd(usd, currency, rate).toFixed(2) })
              }}><option>USD</option><option>ZiG</option></select></label>
            )}
            <label>Amount received<input type="number" inputMode="decimal" min="0" step="0.01" value={r.amount} onFocus={(e) => e.target.select()}
              onChange={(e) => change(i, { amount: e.target.value })} /></label>
            {rows.length > 1 && <button type="button" className="danger text" onClick={() => setRows(rows.filter((_, j) => j !== i))}>Remove</button>}
          </div>
        ))}
        <button type="button" onClick={() => setRows([...rows, { method: 'ecocash', currency: 'USD', amount: (result?.credit ?? 0).toFixed(2) }])}>+ Split payment</button>
        <div className="row">
          <label className="grow">Customer (optional)<select value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
            <option value="">Walk-in</option>
            {data.customers.map((c) => <option key={c.id} value={c.id}>{c.name}{c.phone && ` · ${c.phone}`}</option>)}
          </select></label>
          <button type="button" onClick={() => setNewCustomer(true)}>New</button>
        </div>
        {problem && <p className="error">{problem}</p>}
        {result?.change && <p className="total">Change: {cash(result.change.amount, result.change.currency)}</p>}
        {result && result.credit > 0 && (
          <p className="total">{customer ? `On ${customer.name}'s account` : 'Still to pay'}: {money(result.credit)}
            {customer && <span className="muted"> (owes {money(customer.balance)}, limit {money(customer.credit_limit)})</span>}</p>
        )}
      </Modal>
      {newCustomer && <CustomerDialog onClose={() => setNewCustomer(false)} onSaved={setCustomerId} />}
    </>
  )
}
