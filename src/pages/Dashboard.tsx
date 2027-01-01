import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { SalesChart } from '../components/SalesChart'
import { Tile } from '../components/ui'
import { useShop } from '../context/shop'
import { loadPeriod } from '../lib/api'
import { dateTime, daysAgo, isoDate, money, quantity } from '../lib/format'
import { byBranch, financials, salesOverTime } from '../lib/stats'
import type { MoneyEntry, Sale } from '../lib/types'

const today = <T extends { created_at: string }>(rows: T[]) => rows.filter((r) => isoDate(new Date(r.created_at)) === daysAgo(0))

export function Dashboard() {
  const { data, account, branch, can, stock } = useShop()
  const [all, setAll] = useState(false)
  const [everywhere, setEverywhere] = useState<{ sales: Sale[]; money: MoneyEntry[] } | null>(null)
  const reports = can('reports')
  const severalShops = reports && account.openable.length > 1

  // Loaded again when this shop changes, which is a good moment to refresh the others.
  useEffect(() => {
    if (!all) return
    let cancelled = false
    loadPeriod(account.openable, daysAgo(29), daysAgo(0)).then((next) => { if (!cancelled) setEverywhere(next) }, () => setAll(false))
    return () => { cancelled = true }
  }, [all, account.openable, data.sales])

  const { sales, money: entries } = (all && everywhere) || data
  const day = financials(today(sales), today(entries))
  const points = useMemo(() => salesOverTime(sales, daysAgo(29), daysAgo(0)), [sales])
  const low = data.products.map((p) => ({ ...p, left: stock(p.id) })).filter((p) => p.left <= p.low_stock).sort((a, b) => a.left - b.left)
  const ids = all ? account.openable : [branch.id]
  const units = data.stock.reduce((n, s) => (ids.includes(s.branch_id) ? n + s.quantity : n), 0)

  return (
    <>
      <div className="page-head">
        <div><h1>Dashboard</h1><p className="muted">{all ? 'All shops' : branch.name}, today{reports ? '' : ' (your own sales)'}</p></div>
        <div className="buttons">
          {severalShops && <button aria-pressed={all} onClick={() => setAll(!all)}>{all ? 'Show this shop' : 'Show all shops'}</button>}
          <Link className="file primary" to="/pos">New sale</Link>
        </div>
      </div>

      {data.products.length === 0 && can('inventory') && (
        <section className="card stack">
          <h2>Get started</h2>
          <Link to="/products">1. Add your products, or import them from Excel</Link>
          {can('admin') && <Link to="/staff">2. Give your employees a role and a shop</Link>}
          {can('admin') && <Link to="/settings">3. Set your VAT and ZiG rate</Link>}
        </section>
      )}

      <section className="tiles">
        <Tile label="Today's sales" value={money(day.total)} tone="accent" />
        <Tile label="Transactions" value={quantity(day.transactions)} />
        {reports && <Tile label="Expenses" value={money(day.expenses)} />}
        {reports && <Tile label="Estimated profit" value={money(day.netProfit)} tone={day.netProfit < 0 ? 'negative' : undefined} />}
        <Tile label="Items in stock" value={quantity(units)} />
        <Tile label="Low-stock products" value={quantity(low.length)} tone={low.length ? 'negative' : undefined} />
        <Tile label="Customers owe" value={money(data.customers.reduce((n, c) => n + Math.max(0, c.balance), 0))} />
      </section>

      <section className="card"><h2>Sales, last 30 days</h2><SalesChart points={points} /></section>

      {all && everywhere && (
        <section className="card">
          <h2>Shops, last 30 days</h2>
          {account.branches.filter((b) => account.openable.includes(b.id)).map((b) => {
            const row = byBranch(sales, (id) => id).find((r) => r.label === b.id)
            return <div className="item order" key={b.id}><span className="grow">{b.name}</span><span className="muted">{row?.count ?? 0} sales</span><strong>{money(row?.amount ?? 0)}</strong></div>
          })}
        </section>
      )}

      <div className="halves">
        <section className="card">
          <h2>Recent transactions</h2>
          {sales.slice(0, 6).map((s) => (
            <div className="item order" key={s.id}>
              <span className="grow"><strong>{s.customer_name}</strong><span className="muted">{dateTime(s.created_at)} · {s.cashier_name}</span></span>
              <strong className={s.status === 'refunded' ? 'struck' : ''}>{money(s.total)}</strong>
            </div>
          ))}
          {sales.length === 0 && <p className="empty">No sales yet.</p>}
        </section>
        <section className="card">
          <h2>Low stock in {branch.name}</h2>
          {low.slice(0, 6).map((p) => (
            <div className="item order" key={p.id}>
              <span className="grow">{p.name}</span>
              <strong className="negative">{p.left <= 0 ? 'Out of stock' : `${quantity(p.left)} left`}</strong>
            </div>
          ))}
          {low.length === 0 && <p className="empty">Nothing is running low.</p>}
        </section>
      </div>
    </>
  )
}
