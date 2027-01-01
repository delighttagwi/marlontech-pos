import { useState } from 'react'
import { Modal } from '../components/Modal'
import { ProductImage } from '../components/ProductImage'
import { useShopData } from '../context/shop'
import { useToast } from '../context/toast'
import { addExpense } from '../lib/api'
import { dateTime, isoDate, money, plural } from '../lib/format'
import { buildReport, download, toCsv, toPdf } from '../lib/report'
import { expensesIn, financials, productHighlights } from '../lib/stats'
import { EXPENSE_CATEGORIES, type ExpenseCategory } from '../lib/types'

export function Stats() {
  const { data } = useShopData()
  const [dialog, setDialog] = useState<'expense' | 'report' | null>(null)
  const totals = financials(data.sales, data.purchaseOrders, data.expenses)
  const { topByRevenue, topByUnits, lowestStock } = productHighlights(data.products, data.sales)

  const highlights = [
    ['Top product (revenue)', topByRevenue?.productId, topByRevenue?.name, topByRevenue && `${money(topByRevenue.revenue)} revenue`],
    ['Trending product (units)', topByUnits?.productId, topByUnits?.name, topByUnits && `${plural(topByUnits.units, 'unit')} sold`],
    ['Lowest stock', lowestStock?.id, lowestStock?.name, lowestStock && `${plural(lowestStock.stock_quantity, 'unit')} left`],
  ] as const

  return (
    <>
      <div className="page-head">
        <div><h1>Statistics &amp; analytics</h1><p className="muted">Profit analysis, top products and expense tracking.</p></div>
        <button className="primary" onClick={() => setDialog('report')}>Produce report</button>
      </div>
      <section className="card">
        <div className="row">
          <div>
            <span className="muted">Net profit</span>
            <strong className={`figure ${totals.netProfit < 0 ? 'negative' : 'accent'}`}>{money(totals.netProfit)}</strong>
          </div>
          <div className="margin"><span className="muted">Margin</span><strong>{totals.margin.toFixed(1)}%</strong></div>
        </div>
        <hr />
        <div className="columns">
          <div><span className="muted">Gross sales revenue</span><strong className="subfigure">{money(totals.revenue)}</strong></div>
          <div><span className="muted">Total expenses &amp; costs</span><strong className="subfigure negative">{money(totals.totalExpenses)}</strong></div>
        </div>
      </section>
      <h2>Product analysis</h2>
      <section className="thirds">
        {highlights.map(([label, id, name, detail]) => (
          <div className="card item" key={label}>
            <ProductImage productId={id} />
            <div className="grow">
              <span className="muted">{label}</span>
              <strong>{name ?? 'N/A'}</strong>
              <span className="accent">{detail}</span>
            </div>
          </div>
        ))}
      </section>
      <h2>Expenses by category</h2>
      <section className="thirds">
        {EXPENSE_CATEGORIES.map((category) => (
          <div className="card" key={category}>
            <span className="muted">{category}</span>
            <strong className="subfigure">{money(expensesIn(data.expenses, category))}</strong>
          </div>
        ))}
      </section>
      <div className="page-head">
        <h2>Expense records</h2>
        <button onClick={() => setDialog('expense')}>+ Add expense</button>
      </div>
      <div className="list">
        {data.expenses.map((e) => (
          <div className="card item" key={e.id}>
            <div className="grow">
              <strong>{e.title}</strong>
              <span className="muted">{e.category} · {dateTime(e.created_at)}</span>
            </div>
            <strong className="negative">{money(e.amount)}</strong>
          </div>
        ))}
      </div>
      {data.expenses.length === 0 && <p className="empty">No expenses recorded yet.</p>}
      {dialog === 'expense' && <ExpenseDialog onClose={() => setDialog(null)} />}
      {dialog === 'report' && <ReportDialog onClose={() => setDialog(null)} />}
    </>
  )
}

function ExpenseDialog({ onClose }: { onClose: () => void }) {
  const { refresh } = useShopData()
  const notify = useToast()
  const [category, setCategory] = useState<ExpenseCategory>('Daily Expenses')
  const [title, setTitle] = useState('')
  const [amount, setAmount] = useState('')

  return (
    <Modal title="Record expense" submitLabel="Save expense" onClose={onClose} onSubmit={async () => {
      await addExpense({ category, title: title.trim() || 'General Expense', amount: Number(amount) })
      notify('Expense recorded.')
      await refresh()
    }}>
      <label>Category
        <select value={category} onChange={(e) => setCategory(e.target.value as ExpenseCategory)}>
          {EXPENSE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
        </select>
      </label>
      <label>Description<input placeholder="General Expense" value={title} onChange={(e) => setTitle(e.target.value)} /></label>
      <label>Amount ($)
        <input type="number" inputMode="decimal" min="0.01" step="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} />
      </label>
    </Modal>
  )
}

const daysAgo = (days: number) => {
  const date = new Date()
  date.setDate(date.getDate() - days)
  return isoDate(date)
}

function ReportDialog({ onClose }: { onClose: () => void }) {
  const { user, data } = useShopData()
  const notify = useToast()
  const [from, setFrom] = useState(() => daysAgo(30))
  const [to, setTo] = useState(() => daysAgo(0))
  const [format, setFormat] = useState<'pdf' | 'csv'>('pdf')
  const preset = (start: string) => {
    setFrom(start)
    setTo(daysAgo(0))
  }

  return (
    <Modal title="Produce financial report" submitLabel="Download" onClose={onClose} onSubmit={async () => {
      if (from > to) throw new Error('The start date must be before the end date.')
      const report = buildReport(data, user.email ?? '', from, to)
      const blob = format === 'pdf' ? await toPdf(report) : new Blob([toCsv(report)], { type: 'text/csv;charset=utf-8' })
      download(blob, `Financial_Report_${from}_to_${to}.${format}`)
      notify('Report downloaded.')
    }}>
      <div className="buttons">
        <button type="button" onClick={() => preset(daysAgo(7))}>Last 7 days</button>
        <button type="button" onClick={() => preset(daysAgo(30))}>Last 30 days</button>
        <button type="button" onClick={() => preset('1970-01-01')}>All time</button>
      </div>
      <div className="columns">
        <label>From<input type="date" required value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>To<input type="date" required value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      <label>Format
        <select value={format} onChange={(e) => setFormat(e.target.value as 'pdf' | 'csv')}>
          <option value="pdf">PDF document</option>
          <option value="csv">Spreadsheet (CSV, opens in Excel)</option>
        </select>
      </label>
    </Modal>
  )
}
