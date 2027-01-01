import { useEffect, useMemo, useState } from 'react'
import { Modal } from '../components/Modal'
import { ProductImage } from '../components/ProductImage'
import { PageHead, Table, Tabs } from '../components/ui'
import { useShop } from '../context/shop'
import { useToast } from '../context/toast'
import { loadMovements, removePhoto, rpc, uploadPhoto } from '../lib/api'
import { useForm } from '../lib/form'
import { dateTime, errorMessage, money, quantity } from '../lib/format'
import { compressImage } from '../lib/image'
import { IMPORT_COLUMNS, parseProducts } from '../lib/importProducts'
import { download } from '../lib/native'
import type { Product, StockMovement } from '../lib/types'

type Dialog = { kind: 'edit'; product?: Product } | { kind: 'stock'; product: Product } | { kind: 'import' }
const PAGE = 100

export function Products() {
  const { can } = useShop()
  const [tab, setTab] = useState<'Products' | 'Stock history'>('Products')
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const close = () => setDialog(null)
  const manage = can('inventory')

  return (
    <>
      <PageHead title="Products & inventory">
        {manage && <><button onClick={() => setDialog({ kind: 'import' })}>Import from Excel</button>
          <button className="primary" onClick={() => setDialog({ kind: 'edit' })}>+ Add product</button></>}
      </PageHead>
      {manage && <Tabs tabs={['Products', 'Stock history'] as const} value={tab} onChange={setTab} />}
      {tab === 'Products' ? <ProductList onOpen={setDialog} /> : <History />}
      {dialog?.kind === 'edit' && <ProductDialog product={dialog.product} onClose={close} />}
      {dialog?.kind === 'stock' && <StockDialog product={dialog.product} onClose={close} />}
      {dialog?.kind === 'import' && <ImportDialog onClose={close} />}
    </>
  )
}

function ProductList({ onOpen }: { onOpen: (dialog: Dialog) => void }) {
  const { data, can, stock } = useShop()
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [level, setLevel] = useState<'' | 'low' | 'out'>('')
  const [limit, setLimit] = useState(PAGE)
  const categories = [...new Set(data.products.map((p) => p.category).filter(Boolean))].sort()
  const term = query.trim().toLowerCase()
  const products = data.products.filter((p) =>
    `${p.name} ${p.category} ${p.code} ${p.barcode}`.toLowerCase().includes(term) && (!category || p.category === category)
    && (level === '' || (level === 'out' ? stock(p.id) <= 0 : stock(p.id) <= p.low_stock)))

  return (
    <>
      <div className="filters">
        <input type="search" aria-label="Search products" placeholder="Search name, code or barcode" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">All categories</option>{categories.map((c) => <option key={c}>{c}</option>)}
        </select>
        <select aria-label="Stock level" value={level} onChange={(e) => setLevel(e.target.value as typeof level)}>
          <option value="">Any stock level</option><option value="low">Low stock</option><option value="out">Out of stock</option>
        </select>
      </div>
      <div className="list">
        {products.slice(0, limit).map((p) => {
          const left = stock(p.id)
          return (
            <div className="card item wrap" key={p.id}>
              <ProductImage product={p} />
              <div className="grow">
                <strong>{p.name}</strong>
                <span className="muted">{[p.category, p.code, p.barcode].filter(Boolean).join(' · ') || 'No category'}</span>
                {p.cost_price !== undefined && <span className="muted">Cost {money(p.cost_price)} · Profit {money(p.selling_price - p.cost_price)} each</span>}
              </div>
              <div className="end">
                <strong className="accent">{money(p.selling_price)}</strong>
                <span className={left <= p.low_stock ? 'negative' : 'muted'}>{left <= 0 ? 'Out of stock' : `${quantity(left)} in stock`}{left < 0 && ` (${quantity(left)})`}</span>
              </div>
              {can('inventory') && (
                <div className="buttons">
                  <button onClick={() => onOpen({ kind: 'stock', product: p })}>Stock</button>
                  <button onClick={() => onOpen({ kind: 'edit', product: p })}>Edit</button>
                </div>
              )}
            </div>
          )
        })}
      </div>
      {products.length > limit && <button onClick={() => setLimit(limit + PAGE)}>Show more</button>}
      {products.length === 0 && <p className="empty">{data.products.length ? 'No products match.' : 'No products yet.'}</p>}
    </>
  )
}

function ProductDialog({ product, onClose }: { product?: Product; onClose: () => void }) {
  const { business, branch, images, online, refresh, save } = useShop()
  const notify = useToast()
  const [id] = useState(() => product?.id ?? crypto.randomUUID())
  const { form, field } = useForm({
    name: product?.name ?? '', code: product?.code ?? '', barcode: product?.barcode ?? '', category: product?.category ?? '',
    cost_price: product ? String(product.cost_price ?? 0) : '', selling_price: product ? String(product.selling_price) : '',
    opening_stock: '', low_stock: String(product?.low_stock ?? 5),
  })
  const [taxable, setTaxable] = useState(product?.taxable ?? true)
  // A Blob replaces the photo, null removes it, undefined leaves it alone.
  const [photo, setPhoto] = useState<Blob | null | undefined>(undefined)
  const preview = useMemo(() => (photo ? URL.createObjectURL(photo) : undefined), [photo])
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])
  const shown = preview ?? (photo === undefined && product?.image_path ? images[product.image_path] : undefined)
  const profit = Number(form.selling_price) - Number(form.cost_price)

  return (
    <Modal title={product ? 'Edit product' : 'Add product'} submitLabel="Save" onClose={onClose} onSubmit={async () => {
      const old = product?.image_path ?? null
      const noPhoto = Boolean(photo) && !online // photos cannot wait on the device
      const image_path = photo && !noPhoto ? await uploadPhoto(business.id, photo) : photo === null ? null : old
      let result
      try {
        result = await save('save_product', {
          ...form, id, business_id: business.id, branch_id: branch.id, taxable, image_path, cost_price: Number(form.cost_price),
          selling_price: Number(form.selling_price), opening_stock: Number(form.opening_stock), low_stock: Number(form.low_stock),
        })
      } catch (e) {
        if (photo && !noPhoto && image_path) await removePhoto(image_path)
        throw e
      }
      if (photo !== undefined && old && result === 'saved') await removePhoto(old)
      notify(result === 'saved' ? 'Product saved.' : `Saved on this device. It will be sent when internet returns.${noPhoto ? ' Add the photo once you are online.' : ''}`)
    }}>
      <div className="photo">
        <div className="thumb large">{shown ? <img src={shown} alt="Product" /> : <span className="muted">No photo</span>}</div>
        <div className="stack">
          <label className="file">Choose photo
            <input type="file" accept="image/*" onChange={async (e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) await compressImage(file).then(setPhoto, () => notify('That file could not be read as an image.', 'error'))
            }} />
          </label>
          {shown && <button type="button" className="danger text" onClick={() => setPhoto(null)}>Remove photo</button>}
        </div>
      </div>
      <label>Product name<input required {...field('name')} /></label>
      <div className="columns">
        <label>Product code<input {...field('code')} /></label>
        <label>Barcode<input {...field('barcode')} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault() /* sent by scanners */ }} /></label>
        <label>Category<input {...field('category')} /></label>
        <label>Warn when stock is at<input type="number" min="0" step="any" {...field('low_stock')} /></label>
        <label>Buying price ($)<input type="number" inputMode="decimal" min="0" step="0.01" placeholder="0.00" {...field('cost_price')} /></label>
        <label>Selling price ($)<input type="number" inputMode="decimal" min="0" step="0.01" required {...field('selling_price')} /></label>
        {!product && <label>Opening stock in {branch.name}<input type="number" min="0" step="any" placeholder="0" {...field('opening_stock')} /></label>}
      </div>
      <label className="check"><input type="checkbox" checked={taxable} onChange={(e) => setTaxable(e.target.checked)} /> VAT applies to this product</label>
      <p className={profit < 0 ? 'negative' : 'muted'}>Profit on each: {money(profit)}</p>
      {product && (
        <button type="button" className="danger text" onClick={async () => {
          if (!confirm(`Delete ${product.name}? Past sales are kept.`)) return
          try {
            await rpc('archive_product', { p_id: product.id })
            notify('Product deleted.')
            onClose()
            await refresh()
          } catch (e) {
            notify(errorMessage(e), 'error')
          }
        }}>Delete product</button>
      )}
    </Modal>
  )
}

function StockDialog({ product, onClose }: { product: Product; onClose: () => void }) {
  const { account, branch, data, stock, save } = useShop()
  const notify = useToast()
  const [id] = useState(() => crypto.randomUUID()) // Same id on a retry, so stock never moves twice.
  const others = account.branches.filter((b) => b.id !== branch.id && b.active)
  const [action, setAction] = useState<'Correct stock' | 'Send to another shop'>('Correct stock')
  const { form, field } = useForm({ counted: String(stock(product.id)), reason: '', to: others[0]?.id ?? '', quantity: '' })
  const change = Math.round((Number(form.counted) - stock(product.id)) * 1000) / 1000

  return (
    <Modal title={product.name} submitLabel={action === 'Correct stock' ? 'Save count' : 'Send stock'} onClose={onClose} onSubmit={async () => {
      let result
      if (action === 'Correct stock') {
        if (change === 0) throw new Error('The count is the same as the current stock.')
        result = await save('adjust_stock', { p_id: id, p_branch: branch.id, p_product: product.id, p_change: change, p_note: form.reason })
      } else {
        if (Number(form.quantity) > stock(product.id)) throw new Error(`Only ${quantity(stock(product.id))} in stock.`)
        result = await save('transfer_stock', { p_id: id, p_from: branch.id, p_to: form.to, p_product: product.id, p_quantity: Number(form.quantity) })
      }
      notify(result === 'saved' ? 'Stock updated.' : 'Saved on this device. It will be sent when internet returns.')
    }}>
      {account.branches.filter((b) => account.openable.includes(b.id)).map((b) => (
        <div className="row" key={b.id}><span>{b.name}</span><strong>{quantity(data.stock.find((s) => s.branch_id === b.id && s.product_id === product.id)?.quantity ?? 0)}</strong></div>
      ))}
      {others.length > 0 && <Tabs tabs={['Correct stock', 'Send to another shop'] as const} value={action} onChange={setAction} />}
      {action === 'Correct stock' ? (
        <>
          <label>Counted in {branch.name}<input type="number" min="0" step="any" required {...field('counted')} /></label>
          <label>Reason<input required placeholder="Stock count, damaged, expired…" {...field('reason')} /></label>
          <p className="muted">Change: {change > 0 && '+'}{quantity(change)}</p>
        </>
      ) : (
        <>
          <label>Send to<select {...field('to')}>{others.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
          <label>Quantity<input type="number" min="0.001" step="any" required {...field('quantity')} /></label>
        </>
      )}
    </Modal>
  )
}

function ImportDialog({ onClose }: { onClose: () => void }) {
  const { business, branch, data, refresh } = useShop()
  const notify = useToast()
  const [rows, setRows] = useState<ReturnType<typeof parseProducts> | null>(null)
  const [error, setError] = useState('')

  return (
    <Modal title="Import products from Excel" submitLabel={rows ? `Import ${rows.length} products` : 'Import'} onClose={onClose} onSubmit={async () => {
      if (!rows) throw new Error('Choose a file first.')
      // The same code or barcode updates the product already there; stock is then left alone.
      const existing = (r: (typeof rows)[0]) => data.products.find((p) => (r.barcode && p.barcode === r.barcode) || (r.code && p.code.toLowerCase() === r.code.toLowerCase()))
      const count = await rpc<number>('import_products', { p_rows: rows.map((r) => {
        const old = existing(r)
        return {
          ...r, code: r.code || old?.code || '', barcode: r.barcode || old?.barcode || '', taxable: old?.taxable ?? true,
          image_path: old?.image_path ?? null, id: old?.id ?? crypto.randomUUID(), business_id: business.id, branch_id: branch.id,
        }
      }) })
      notify(`${count} products imported.`)
      await refresh()
    }}>
      <p>The first row must hold these column names: {IMPORT_COLUMNS.join(', ')}. Only Name and Selling price are required.</p>
      <p className="muted">Opening stock goes to {branch.name}. A row whose code or barcode you already have updates that product and leaves its stock alone.</p>
      <div className="buttons">
        <button type="button" onClick={async () => {
          const { default: writeExcel } = await import('write-excel-file/browser')
          const file = writeExcel([IMPORT_COLUMNS, ['Cooking oil 2L', 'OIL2', '6001234567890', 'Groceries', 3.2, 4, 24, 6]]
            .map((row) => row.map((value) => ({ value, type: typeof value === 'number' ? Number : String }) as { value: string; type: typeof String })))
          await download(await file.toBlob(), 'products-template.xlsx')
        }}>Download a template</button>
        <label className="file">Choose Excel file
          <input type="file" accept=".xlsx" onChange={async (e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (!file) return
            setRows(null)
            setError('')
            try {
              const { readSheet } = await import('read-excel-file/browser')
              setRows(parseProducts(await readSheet(file)))
            } catch (problem) {
              setError(errorMessage(problem))
            }
          }} />
        </label>
      </div>
      {error && <p className="error">{error}</p>}
      {rows && <p>{rows.length} products ready: {rows.slice(0, 3).map((r) => r.name).join(', ')}{rows.length > 3 && '…'}</p>}
    </Modal>
  )
}

function History() {
  const { branch, data } = useShop()
  const [rows, setRows] = useState<StockMovement[] | null>(null)
  useEffect(() => { loadMovements(branch.id).then(setRows, () => setRows([])) }, [branch.id, data.stock])
  if (!rows) return <p className="empty">Loading…</p>
  return <Table section={{
    columns: [{ label: 'Date' }, { label: 'Product' }, { label: 'Type' }, { label: 'Note' }, { label: 'Change', kind: 'number' }],
    rows: rows.map((r) => [dateTime(r.created_at), r.product_name, r.kind.replace('_', ' '), r.note, r.change]),
  }} />
}
