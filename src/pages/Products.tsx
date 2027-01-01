import { useEffect, useMemo, useState } from 'react'
import { Modal } from '../components/Modal'
import { ProductImage } from '../components/ProductImage'
import { useShopData } from '../context/shop'
import { useToast } from '../context/toast'
import { saveProduct } from '../lib/api'
import { money, plural } from '../lib/format'
import { compressImage } from '../lib/image'
import type { Product } from '../lib/types'

export function Products() {
  const { data } = useShopData()
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<Product | 'new' | null>(null)
  const term = query.trim().toLowerCase()
  const products = data.products.filter((p) => `${p.name} ${p.category}`.toLowerCase().includes(term))

  return (
    <>
      <div className="page-head">
        <div><h1>Products</h1><p className="muted">Select a product to edit it.</p></div>
        <button className="primary" onClick={() => setEditing('new')}>+ Create product</button>
      </div>
      <input type="search" aria-label="Search products" placeholder="Search products" value={query} onChange={(e) => setQuery(e.target.value)} />
      <div className="list">
        {products.map((p) => (
          <button className="card item" key={p.id} onClick={() => setEditing(p)}>
            <ProductImage productId={p.id} />
            <div className="grow">
              <strong>{p.name}</strong>
              <span className="muted">{p.category || 'No category'}</span>
              <span className="muted">Cost {money(p.cost_price)}</span>
            </div>
            <div className="end">
              <strong className="accent">{money(p.selling_price)}</strong>
              <span className={p.stock_quantity === 0 ? 'negative' : 'muted'}>{plural(p.stock_quantity, 'unit')}</span>
            </div>
          </button>
        ))}
      </div>
      {products.length === 0 && (
        <p className="empty">{term ? 'No products match your search.' : 'No products yet. Create one to get started.'}</p>
      )}
      {editing && <ProductDialog product={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </>
  )
}

function ProductDialog({ product, onClose }: { product?: Product; onClose: () => void }) {
  const { user, images, refresh } = useShopData()
  const notify = useToast()
  const [form, setForm] = useState({
    name: product?.name ?? '',
    category: product?.category ?? '',
    cost: product ? String(product.cost_price) : '',
    selling: product ? String(product.selling_price) : '',
    stock: product ? String(product.stock_quantity) : '',
  })
  const [photo, setPhoto] = useState<Blob | null | undefined>(undefined)
  const preview = useMemo(() => (photo ? URL.createObjectURL(photo) : undefined), [photo])
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])
  const shown = preview ?? (photo === undefined && product?.image_path ? images[product.image_path] : undefined)

  const field = (key: keyof typeof form) => ({
    value: form[key],
    onChange: (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value }),
  })

  return (
    <Modal title={product ? 'Edit product' : 'Create product'} submitLabel={product ? 'Save changes' : 'Save product'}
      onClose={onClose} onSubmit={async () => {
        if (!form.name.trim()) throw new Error('Product name is required.')
        await saveProduct(user.id, {
          name: form.name.trim(),
          category: form.category.trim(),
          cost_price: Number(form.cost),
          selling_price: Number(form.selling),
          stock_quantity: Number(form.stock),
        }, product, photo)
        notify(product ? 'Product updated.' : 'Product created.')
        await refresh()
      }}>
      <div className="photo">
        <div className="thumb large">{shown ? <img src={shown} alt="Product" /> : <span className="muted">No photo</span>}</div>
        <div className="stack">
          <label className="file">Choose photo
            <input type="file" accept="image/*" onChange={async (e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (!file) return
              try {
                setPhoto(await compressImage(file))
              } catch {
                notify('That file could not be read as an image.', 'error')
              }
            }} />
          </label>
          {shown && <button type="button" className="danger text" onClick={() => setPhoto(null)}>Remove photo</button>}
        </div>
      </div>
      <label>Product name<input required {...field('name')} /></label>
      <label>Category<input {...field('category')} /></label>
      <div className="columns">
        <label>Cost price ($)<input type="number" inputMode="decimal" min="0" step="0.01" placeholder="0.00" {...field('cost')} /></label>
        <label>Selling price ($)<input type="number" inputMode="decimal" min="0" step="0.01" placeholder="0.00" {...field('selling')} /></label>
      </div>
      <label>{product ? 'Stock' : 'Initial stock'}
        <input type="number" inputMode="numeric" min="0" step="1" placeholder="0" {...field('stock')} />
      </label>
    </Modal>
  )
}
