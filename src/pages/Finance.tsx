import { useState } from 'react'
import { emptyMoney, MoneyFields, type MoneyForm } from '../components/AccountPayment'
import { Modal } from '../components/Modal'
import { PageHead, Table, Tabs, Tile } from '../components/ui'
import { useShop } from '../context/shop'
import { useToast } from '../context/toast'
import { rpc } from '../lib/api'
import { useForm } from '../lib/form'
import { cash, dateTime, daysAgo, isoDate, money } from '../lib/format'
import { byMethod, financials } from '../lib/stats'
import { METHODS, type MoneyEntry, type Shift } from '../lib/types'

const CATEGORIES = ['Daily Expenses', 'Monthly Expenses', 'Rent', 'Salaries', 'Transport', 'Utilities', 'Miscellaneous']
const LABELS: Record<MoneyEntry['kind'], string> = {
  expense: 'Expense', cash_in: 'Cash in', cash_out: 'Cash out', refund: 'Refund', customer_payment: 'Customer payment', supplier_payment: 'Supplier payment',
}
type EntryKind = 'expense' | 'cash_in' | 'cash_out'

export function Finance() {
  const { data, can, user } = useShop()
  const [tab, setTab] = useState<'Today' | 'Money in and out' | 'Shifts'>('Today')
  const [entry, setEntry] = useState<EntryKind | null>(null)
  const [shift, setShift] = useState<'open' | Shift | null>(null)
  const mine = data.shifts.find((s) => s.user_id === user.id && !s.closed_at)
  const isToday = (r: { created_at: string }) => isoDate(new Date(r.created_at)) === daysAgo(0)
  const sales = data.sales.filter(isToday)
  const entries = data.money.filter(isToday)
  const day = financials(sales, entries)
  const sum = (kind: MoneyEntry['kind']) => entries.filter((e) => e.kind === kind).reduce((n, e) => n + e.amount_usd, 0)

  return (
    <>
      <PageHead title="Expenses & finance">
        <button onClick={() => setEntry('cash_in')}>Cash in</button>
        <button onClick={() => setEntry('cash_out')}>Cash out</button>
        {can('finance') && <button className="primary" onClick={() => setEntry('expense')}>+ Expense</button>}
      </PageHead>
      <section className="card row">
        <div>
          <strong>{mine ? 'Your shift is open' : 'You have no open shift'}</strong>
          <p className="muted">{mine ? `Since ${dateTime(mine.opened_at)}, started with ${cash(mine.opening_usd, 'USD')}` : 'Open one to have your cash checked at the end of the day.'}</p>
        </div>
        <button onClick={() => setShift(mine ?? 'open')}>{mine ? 'Count cash and close' : 'Open shift'}</button>
      </section>
      <Tabs tabs={['Today', 'Money in and out', 'Shifts'] as const} value={tab} onChange={setTab} />
      {tab === 'Today' && (
        <>
          <section className="tiles">
            <Tile label="Sales" value={money(day.total)} tone="accent" />
            {can('finance') && <Tile label="Expenses" value={money(day.expenses)} />}
            {can('reports') && <Tile label="Gross profit" value={money(day.grossProfit)} />}
            <Tile label="Customer payments" value={money(sum('customer_payment'))} />
            <Tile label="Cash in" value={money(sum('cash_in'))} />
            <Tile label="Cash out" value={money(sum('cash_out'))} />
          </section>
          <h2>Payments received today</h2>
          <Table section={{ columns: [{ label: 'Method' }, { label: 'Payments', kind: 'number' }, { label: 'Amount (USD)', kind: 'money' }], rows: byMethod(sales).map((r) => [r.label, r.count, r.amount]) }} />
        </>
      )}
      {tab === 'Money in and out' && <Table section={{
        columns: [{ label: 'Date' }, { label: 'Type' }, { label: 'Details' }, { label: 'Method' }, { label: 'By' }, { label: 'Amount' }],
        rows: data.money.map((m) => [dateTime(m.created_at), LABELS[m.kind], [m.category, m.description].filter(Boolean).join(': '), METHODS[m.method],
          m.pending ? 'Waiting to be sent' : m.user_name, `${m.direction < 0 ? '-' : '+'}${cash(m.amount, m.currency)}`]),
      }} />}
      {tab === 'Shifts' && (
        <div className="list">
          {data.shifts.map((s) => (
            <div className="card item wrap" key={s.id}>
              <div className="grow"><strong>{s.cashier_name}</strong><span className="muted">{dateTime(s.opened_at)} to {s.closed_at ? dateTime(s.closed_at) : 'now'}</span>{s.note && <span>{s.note}</span>}</div>
              {s.closed_at ? <Difference shift={s} /> : (s === mine || can('finance')) && <button onClick={() => setShift(s)}>Close</button>}
            </div>
          ))}
          {data.shifts.length === 0 && <p className="empty">No shifts in the last 31 days.</p>}
        </div>
      )}
      {entry && <EntryDialog kind={entry} onClose={() => setEntry(null)} />}
      {shift && <ShiftDialog shift={shift === 'open' ? undefined : shift} onClose={() => setShift(null)} />}
    </>
  )
}

function Difference({ shift }: { shift: Shift }) {
  const lines = ([['USD', shift.counted_usd, shift.expected_usd], ['ZiG', shift.counted_zig, shift.expected_zig]] as const)
    .filter(([currency, counted, expected]) => currency === 'USD' || counted || expected)
  return (
    <div className="end">
      {lines.map(([currency, counted, expected]) => {
        const difference = Math.round(((counted ?? 0) - (expected ?? 0)) * 100) / 100
        return <span key={currency} className={difference === 0 ? 'muted' : 'negative'}>
          Counted {cash(counted ?? 0, currency)}, expected {cash(expected ?? 0, currency)}
          {difference !== 0 && ` (${difference > 0 ? 'over' : 'short'} ${cash(Math.abs(difference), currency)})`}
        </span>
      })}
    </div>
  )
}

function EntryDialog({ kind, onClose }: { kind: EntryKind; onClose: () => void }) {
  const { branch, save } = useShop()
  const notify = useToast()
  const [id] = useState(() => crypto.randomUUID())
  const { form, field } = useForm<MoneyForm>({ ...emptyMoney, category: kind === 'expense' ? CATEGORIES[0] : '' })
  return (
    <Modal title={LABELS[kind]} submitLabel="Save" onClose={onClose} onSubmit={async () => {
      const result = await save('record_money', { ...form, id, kind, branch_id: branch.id, amount: Number(form.amount) })
      notify(result === 'saved' ? 'Saved.' : 'Saved on this device until internet returns.')
    }}>
      {kind === 'expense' && <label>Category<select {...field('category')}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></label>}
      <label>{kind === 'expense' ? 'Description' : 'Reason'}<input required {...field('description')} /></label>
      <MoneyFields field={field} cashOnly={kind !== 'expense'} />
    </Modal>
  )
}

function ShiftDialog({ shift, onClose }: { shift?: Shift; onClose: () => void }) {
  const { branch, business, operations, refresh } = useShop()
  const notify = useToast()
  const [id] = useState(() => shift?.id ?? crypto.randomUUID())
  const { form, field } = useForm({ usd: '', zig: '', note: '' })
  return (
    <Modal title={shift ? `Close shift: ${shift.cashier_name}` : 'Open shift'} submitLabel={shift ? 'Close shift' : 'Open shift'} onClose={onClose} onSubmit={async () => {
      if (shift) {
        if (operations.some((o) => !o.error)) throw new Error('Some sales on this device are still waiting to be sent. Close the shift once you are online.')
        const closed = await rpc<Shift>('close_shift', { p_id: id, p_usd: Number(form.usd), p_zig: Number(form.zig), p_note: form.note })
        const difference = (closed.counted_usd ?? 0) - (closed.expected_usd ?? 0)
        notify(Math.abs(difference) < 0.005 ? 'Shift closed. The USD cash is correct.' : `Shift closed. USD cash is ${difference > 0 ? 'over' : 'short'} by ${money(Math.abs(difference))}.`)
      } else {
        await rpc('open_shift', { p_id: id, p_branch: branch.id, p_usd: Number(form.usd), p_zig: Number(form.zig) })
        notify('Shift opened.')
      }
      await refresh()
    }}>
      <p className="muted">{shift ? 'Count the cash in the drawer. The expected amount is shown after you close.' : 'Enter the cash in the drawer before the first sale.'}</p>
      <label>USD cash<input type="number" min="0" step="0.01" required {...field('usd')} /></label>
      {(business.zig_rate > 0 || (shift?.opening_zig ?? 0) > 0) && <label>ZiG cash<input type="number" min="0" step="0.01" {...field('zig')} /></label>}
      {shift && <label>Note<input {...field('note')} /></label>}
    </Modal>
  )
}
