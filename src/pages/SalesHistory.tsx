import { useState } from 'react'
import { Modal } from '../components/Modal'
import { ReceiptDialog } from '../components/Receipt'
import { useShop } from '../context/shop'
import { useToast } from '../context/toast'
import { rpc } from '../lib/api'
import { dateTime, errorMessage, money, quantity, receiptNumber } from '../lib/format'
import type { Sale } from '../lib/types'

const PAGE = 50

/** The last 31 days. Older sales are in Reports. */
export function SalesHistory() {
  const { data, can, refresh } = useShop()
  const notify = useToast()
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const [receipt, setReceipt] = useState<Sale | null>(null)
  const [refunding, setRefunding] = useState<Sale | null>(null)
  const [reason, setReason] = useState('')
  const term = query.trim().toLowerCase()
  const attention = (s: Sale) => s.status === 'refund_requested'
  const sales = data.sales
    .filter((s) => `${receiptNumber(s.id)} ${s.customer_name} ${s.cashier_name} ${s.sale_items.map((i) => i.product_name).join(' ')}`.toLowerCase().includes(term))
    .sort((a, b) => Number(attention(b)) - Number(attention(a)))

  const decline = (sale: Sale) => rpc('decline_refund', { p_sale: sale.id }).then(refresh).catch((e) => notify(errorMessage(e), 'error'))

  return (
    <>
      <input type="search" aria-label="Search sales" placeholder="Search by receipt, customer, cashier or product" value={query}
        onChange={(e) => { setQuery(e.target.value); setLimit(PAGE) }} />
      <div className="list">
        {sales.slice(0, limit).map((s) => (
          <div className="card item wrap" key={s.id}>
            <div className="grow">
              <strong>{s.customer_name} <span className="muted">#{receiptNumber(s.id)}</span></strong>
              <span>{s.sale_items.map((i) => `${quantity(i.quantity)} × ${i.product_name}`).join(', ')}</span>
              <span className="muted">{dateTime(s.created_at)} · {s.cashier_name}</span>
              {s.pending && <span className="accent">Waiting to be sent</span>}
              {s.status === 'refunded' && <span className="negative">Refunded{s.refund_reason && `: ${s.refund_reason}`}</span>}
              {s.status === 'refund_requested' && <span className="negative">Refund requested: {s.refund_reason}</span>}
              {s.review_note && <span className="negative">Check this offline sale: {s.review_note}</span>}
            </div>
            <strong className={s.status === 'refunded' ? 'struck' : 'accent'}>{money(s.total)}</strong>
            <div className="buttons">
              <button onClick={() => setReceipt(s)}>Receipt</button>
              {s.status === 'refund_requested' && can('refund') && <button onClick={() => decline(s)}>Decline</button>}
              {!s.pending && (s.status === 'completed' || (s.status === 'refund_requested' && can('refund'))) && (
                <button className="danger" onClick={() => { setReason(s.refund_reason); setRefunding(s) }}>
                  {s.status === 'refund_requested' ? 'Approve refund' : can('refund') ? 'Refund' : 'Ask for refund'}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
      {sales.length > limit && <button onClick={() => setLimit(limit + PAGE)}>Show more</button>}
      {sales.length === 0 && <p className="empty">{term ? 'No sales match your search.' : 'No sales in the last 31 days.'}</p>}
      {receipt && <ReceiptDialog sale={receipt} onClose={() => setReceipt(null)} />}
      {refunding && (
        <Modal title={can('refund') ? 'Refund sale' : 'Ask for a refund'} submitLabel={can('refund') ? `Refund ${money(refunding.total)}` : 'Send request'}
          onClose={() => setRefunding(null)} onSubmit={async () => {
            const status = await rpc<string>('refund_sale', { p_sale: refunding.id, p_reason: reason })
            notify(status === 'refunded' ? 'Sale refunded and stock returned.' : 'A manager has to approve this refund.')
            await refresh()
          }}>
          <p>The whole sale is cancelled, the items go back into stock, and the payment is returned.</p>
          <label>Reason<input required value={reason} onChange={(e) => setReason(e.target.value)} /></label>
        </Modal>
      )}
    </>
  )
}
