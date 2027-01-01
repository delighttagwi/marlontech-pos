import type { ReactNode } from 'react'
import { formatCell, type Section } from '../lib/report'

export function PageHead({ title, hint, children }: { title: string; hint?: string; children?: ReactNode }) {
  return (
    <div className="page-head">
      <div><h1>{title}</h1>{hint && <p className="muted">{hint}</p>}</div>
      {children && <div className="buttons">{children}</div>}
    </div>
  )
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: readonly T[]; value: T; onChange: (tab: T) => void }) {
  return (
    <div className="tabs">
      {tabs.map((t) => <button type="button" key={t} aria-pressed={t === value} onClick={() => onChange(t)}>{t}</button>)}
    </div>
  )
}

export function Tile({ label, value, tone }: { label: string; value: string; tone?: 'negative' | 'accent' }) {
  return <div className="card tile"><span className="muted">{label}</span><strong className={tone}>{value}</strong></div>
}

export function Table({ section }: { section: Pick<Section, 'columns' | 'rows'> }) {
  if (section.rows.length === 0) return <p className="empty">Nothing to show for this period.</p>
  return (
    <div className="table">
      <table>
        <thead><tr>{section.columns.map((c) => <th key={c.label} className={c.kind && 'num'}>{c.label}</th>)}</tr></thead>
        <tbody>
          {section.rows.map((row, i) => (
            <tr key={i}>{row.map((cell, j) => <td key={j} className={section.columns[j].kind && 'num'}>{formatCell(cell, section.columns[j].kind)}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
