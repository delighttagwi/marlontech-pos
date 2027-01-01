import { useState } from 'react'
import type { Product } from '../lib/types'
import { ProductImage } from './ProductImage'

interface Props {
  products: Product[]
  selected: Product
  onSelect: (product: Product) => void
}

export function ProductPicker({ products, selected, onSelect }: Props) {
  const [query, setQuery] = useState('')
  const term = query.trim().toLowerCase()
  const matches = products.filter((p) => `${p.name} ${p.category}`.toLowerCase().includes(term))

  return (
    <div className="picker">
      <div className="picker-selected">
        <ProductImage productId={selected.id} />
        <div>
          <strong>{selected.name}</strong>
          <span>Available stock: {selected.stock_quantity}</span>
        </div>
      </div>
      <label>
        Find a product
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Type a name or category"
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return
            e.preventDefault() // Enter picks the first match; it must not submit the sale.
            if (term && matches[0]) {
              onSelect(matches[0])
              setQuery('')
            }
          }} />
      </label>
      <ul className="picker-list" aria-label="Products">
        {matches.map((p) => (
          <li key={p.id}>
            <button type="button" aria-pressed={p.id === selected.id} onClick={() => onSelect(p)}>
              <span>{p.name}</span>
              <span className="muted">{p.stock_quantity} in stock</span>
            </button>
          </li>
        ))}
        {matches.length === 0 && <li className="muted">No matching products</li>}
      </ul>
    </div>
  )
}
