import { useShop } from '../context/shop'
import { useToast } from '../context/toast'
import { cash, dateTime, money, quantity, receiptNumber } from '../lib/format'
import { printPage } from '../lib/native'
import { receiptText } from '../lib/receipt'
import { METHODS, type Sale } from '../lib/types'
import { Modal } from './Modal'

export function ReceiptDialog({ sale, change, onClose }: { sale: Sale; change?: string; onClose: () => void }) {
  const { business, account } = useShop()
  const notify = useToast()
  const branch = account.branches.find((b) => b.id === sale.branch_id)!
  const text = receiptText(sale, business, branch)

  return (
    <Modal title={change ? `Change due: ${change}` : 'Receipt'} onClose={onClose}>
      <div className="receipt">
        <h3>{business.name}</h3>
        <p className="lines">{[branch.name, branch.address || business.address, branch.phone || business.phone].filter(Boolean).join('\n')}</p>
        <p>Receipt {receiptNumber(sale.id)}<br />{dateTime(sale.created_at)}<br />Served by {sale.cashier_name}
          {sale.customer_id && <><br />Customer: {sale.customer_name}</>}</p>
        {sale.status === 'refunded' && <p><strong>REFUNDED</strong></p>}
        <table>
          <tbody>
            {sale.sale_items.map((i) => (
              <tr key={i.product_id + i.unit_price}><td>{i.product_name}<br />{quantity(i.quantity)} × {money(i.unit_price)}</td><td>{money(i.total)}</td></tr>
            ))}
            {sale.discount > 0 && <tr><td>Discount</td><td>-{money(sale.discount)}</td></tr>}
            {sale.vat > 0 && <tr><td>VAT {sale.vat_rate}%</td><td>{money(sale.vat)}</td></tr>}
            <tr className="sum"><td>TOTAL</td><td>{money(sale.total)}</td></tr>
            {sale.sale_payments.map((p, i) => <tr key={i}><td>{METHODS[p.method]}</td><td>{cash(p.amount, p.currency)}</td></tr>)}
            {sale.credit > 0 && <tr><td>On account</td><td>{money(sale.credit)}</td></tr>}
          </tbody>
        </table>
        <p>{business.receipt_footer}</p>
      </div>
      <div className="buttons">
        <button type="button" className="primary" onClick={printPage}>Print</button>
        <a className="file" target="_blank" rel="noreferrer" href={`https://wa.me/?text=${encodeURIComponent(text)}`}>WhatsApp</a>
        <button type="button" onClick={() => navigator.clipboard.writeText(text).then(() => notify('Receipt copied.'), () => notify('Could not copy.', 'error'))}>Copy</button>
      </div>
    </Modal>
  )
}
