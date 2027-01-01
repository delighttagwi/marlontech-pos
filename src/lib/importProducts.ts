// Reads a product list from Excel. The first row holds the column names.

export const IMPORT_COLUMNS = ['Name', 'Code', 'Barcode', 'Category', 'Buying price', 'Selling price', 'Stock', 'Low stock']

export interface ImportRow {
  name: string
  code: string
  barcode: string
  category: string
  cost_price: number
  selling_price: number
  opening_stock: number
  low_stock: number
}

export function parseProducts(rows: unknown[][]): ImportRow[] {
  const header = (rows[0] ?? []).map((cell) => String(cell ?? '').trim().toLowerCase())
  const at = (column: string) => header.indexOf(column.toLowerCase())
  for (const needed of ['Name', 'Selling price']) {
    if (at(needed) < 0) throw new Error(`The first row needs a "${needed}" column.`)
  }
  const result = rows.slice(1).flatMap((row, index) => {
    const text = (column: string) => String(row[at(column)] ?? '').trim()
    const number = (column: string, fallback: number) => {
      const raw = text(column).replace(/[$,\s]/g, '')
      const value = raw === '' ? fallback : Number(raw)
      if (!Number.isFinite(value) || value < 0) throw new Error(`Row ${index + 2}: "${text(column)}" is not a valid ${column.toLowerCase()}.`)
      return value
    }
    if (row.every((cell) => String(cell ?? '').trim() === '')) return []
    if (!text('Name')) throw new Error(`Row ${index + 2} has no name.`)
    return [{
      name: text('Name'), code: text('Code'), barcode: text('Barcode'), category: text('Category'),
      cost_price: number('Buying price', 0), selling_price: number('Selling price', 0),
      opening_stock: number('Stock', 0), low_stock: number('Low stock', 5),
    }]
  })
  if (result.length === 0) throw new Error('The file has no products.')
  return result
}
