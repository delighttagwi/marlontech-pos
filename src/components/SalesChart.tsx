import { useState } from 'react'
import { money } from '../lib/format'

/** One bar per day or month. Point at, or tab to, a bar to read its value. */
export function SalesChart({ points }: { points: { label: string; amount: number }[] }) {
  const [active, setActive] = useState<number | null>(null)
  const max = Math.max(...points.map((p) => p.amount), 0)
  if (max === 0) return <p className="empty">No sales in this period yet.</p>
  const shown = active === null ? null : points[active]

  return (
    <figure className="chart">
      <figcaption aria-live="polite">
        {shown ? <><strong>{money(shown.amount)}</strong> <span className="muted">{shown.label}</span></>
          : <span className="muted">Highest: {money(max)}</span>}
      </figcaption>
      <div className="bars" onPointerLeave={() => setActive(null)}>
        {points.map((p, i) => (
          <button type="button" key={p.label} aria-label={`${p.label}: ${money(p.amount)}`} className={i === active ? 'active' : ''}
            onPointerEnter={() => setActive(i)} onFocus={() => setActive(i)} onBlur={() => setActive(null)}>
            <span style={{ height: `${(p.amount / max) * 100}%` }} />
          </button>
        ))}
      </div>
      <div className="row muted axis"><span>{points[0].label}</span><span>{points.at(-1)!.label}</span></div>
    </figure>
  )
}
