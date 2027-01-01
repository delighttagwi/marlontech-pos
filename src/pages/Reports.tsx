import { useEffect, useMemo, useState } from 'react'
import { SalesChart } from '../components/SalesChart'
import { PageHead, Table, Tile } from '../components/ui'
import { useShop } from '../context/shop'
import { useToast } from '../context/toast'
import { loadPeriod } from '../lib/api'
import { dateTime, daysAgo, errorMessage, isoDate, money, quantity } from '../lib/format'
import { download } from '../lib/native'
import { readCache, shopCache } from '../lib/offline'
import { buildReport, toExcel, toPdf } from '../lib/report'
import { financials, salesOverTime } from '../lib/stats'
import type { MoneyEntry, Sale, ShopData } from '../lib/types'

const PRESETS: [string, () => string][] = [
  ['Today', () => daysAgo(0)], ['7 days', () => daysAgo(6)], ['30 days', () => daysAgo(29)],
  ['This month', () => `${daysAgo(0).slice(0, 7)}-01`], ['This year', () => `${daysAgo(0).slice(0, 4)}-01-01`],
]

export function Reports() {
  const { account, business, branch, data, online, syncedAt, user } = useShop()
  const notify = useToast()
  const [from, setFrom] = useState(() => daysAgo(29))
  const [to, setTo] = useState(() => daysAgo(0))
  const [shop, setShop] = useState(branch.id) // '' = all
  const [name, setName] = useState('Profit and loss')
  const [period, setPeriod] = useState<{ sales: Sale[]; money: MoneyEntry[] } | null>(null)
  const [error, setError] = useState('')
  const [local, setLocal] = useState(false) // made from this device's copy
  const [busy, setBusy] = useState(false)
  const branches = useMemo(() => account.branches.filter((b) => (shop ? b.id === shop : account.openable.includes(b.id))), [account, shop])

  useEffect(() => {
    if (!from || !to || from > to) return setError('Choose a start date before the end date.')
    let cancelled = false
    setPeriod(null)
    setError('')
    const fromDevice = async () => {
      if (from < daysAgo(30)) throw new Error('Without internet, reports go back 31 days. Choose a later start date.')
      const copies = await Promise.all(branches.map((b) => (b.id === branch.id ? data : readCache<ShopData>(shopCache(user.id, b.id)))))
      if (copies.some((c) => !c)) throw new Error('Not every shop is stored on this device yet. Choose one shop, or press Sync when you have internet.')
      const inPeriod = (x: { created_at: string }) => { const day = isoDate(new Date(x.created_at)); return day >= from && day <= to }
      return { sales: copies.flatMap((c) => c!.sales).filter(inPeriod), money: copies.flatMap((c) => c!.money).filter(inPeriod) }
    }
    setLocal(!online)
    void (online ? loadPeriod(branches.map((b) => b.id), from, to) : fromDevice()).then(
      (next) => { if (!cancelled) setPeriod(next) }, (e) => { if (!cancelled) setError(errorMessage(e)) })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branches, from, to, online, !online && data])

  const report = useMemo(() => period && buildReport({ business: business.name, branches, from, to, ...period, data }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [period, business.name, data.products, data.stock, data.customers])
  const f = period && financials(period.sales, period.money)
  const section = report?.sections.find((s) => s.title === name) ?? report?.sections[0]

  const save = async (format: 'pdf' | 'xlsx') => {
    if (!report) return
    setBusy(true)
    try {
      await download(await (format === 'pdf' ? toPdf(report) : toExcel(report)), `${business.name} report ${from} to ${to}.${format}`)
    } catch (e) {
      notify(errorMessage(e), 'error')
    }
    setBusy(false)
  }

  return (
    <>
      <PageHead title="Reports & analytics">
        <button disabled={!report || busy} onClick={() => save('xlsx')}>Excel</button>
        <button disabled={!report || busy} onClick={() => save('pdf')}>PDF</button>
      </PageHead>
      <div className="buttons">
        {PRESETS.map(([label, start]) => <button key={label} aria-pressed={from === start() && to === daysAgo(0)} onClick={() => { setFrom(start()); setTo(daysAgo(0)) }}>{label}</button>)}
      </div>
      <div className="filters">
        <label>From<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>To<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <label>Shop<select value={shop} onChange={(e) => setShop(e.target.value)}>
          {account.openable.length > 1 && <option value="">All shops</option>}
          {account.branches.filter((b) => account.openable.includes(b.id)).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select></label>
      </div>
      {local && !error && <p className="banner">Made from this device's copy{syncedAt && `, last synced ${dateTime(syncedAt)}`}. Sales from other devices since then are missing.</p>}
      {error && <p className="error">{error}</p>}
      {!report && !error && <p className="empty">Loading…</p>}
      {report && period && f && section && (
        <>
          <section className="tiles">
            <Tile label="Sales" value={money(f.total)} tone="accent" />
            <Tile label="Transactions" value={quantity(f.transactions)} />
            <Tile label="Gross profit" value={money(f.grossProfit)} />
            <Tile label={`Net profit (${f.margin.toFixed(1)}%)`} value={money(f.netProfit)} tone={f.netProfit < 0 ? 'negative' : undefined} />
          </section>
          <section className="card"><h2>Sales</h2><SalesChart points={salesOverTime(period.sales, from, to)} /></section>
          <label>Report<select value={section.title} onChange={(e) => setName(e.target.value)}>{report.sections.map((s) => <option key={s.title}>{s.title}</option>)}</select></label>
          <Table section={section} />
        </>
      )}
    </>
  )
}
