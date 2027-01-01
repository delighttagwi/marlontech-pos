import { APP_NAME } from '../config'
import { dateTime, isoDate, money, quantity, receiptNumber } from './format'
import { byBranch, byCashier, byExpense, byMethod, financials, productRanks, salesOverTime, stockOf } from './stats'
import type { Branch, MoneyEntry, Sale, ShopData } from './types'

/** One table. The screen, the PDF and the Excel file are all drawn from this. */
export interface Section {
  title: string
  columns: { label: string; kind?: 'money' | 'number' }[]
  rows: (string | number)[][]
}

export interface Report {
  business: string
  shops: string
  from: string
  to: string
  sections: Section[]
}

interface Input {
  business: string
  branches: Branch[]
  from: string
  to: string
  sales: Sale[]
  money: MoneyEntry[]
  data: Pick<ShopData, 'products' | 'customers' | 'stock'>
}

export const formatCell = (value: string | number, kind?: 'money' | 'number') =>
  typeof value === 'string' ? value : kind === 'money' ? money(value) : quantity(value)

export function buildReport({ business, branches, from, to, sales, money: entries, data }: Input): Report {
  const f = financials(sales, entries)
  const ids = branches.map((b) => b.id)
  const branchName = (id: string) => branches.find((b) => b.id === id)?.name ?? ''
  const ranks = productRanks(data.products, sales)
  const amount = { label: 'Amount', kind: 'money' } as const
  const count = { label: 'Transactions', kind: 'number' } as const
  const grouped = (rows: { label: string; count: number; amount: number }[]) => rows.map((r) => [r.label, r.count, r.amount])
  const valuation = data.products.map((p) => {
    const units = stockOf(data.stock, p.id, ids)
    return [p.name, units, units * (p.cost_price ?? 0), units * p.selling_price]
  })
  const column = (rows: (string | number)[][], i: number) => rows.reduce((n, r) => n + (r[i] as number), 0)
  const rankColumns: Section['columns'] = [{ label: 'Product' }, { label: 'Units sold', kind: 'number' }, { label: 'Sales', kind: 'money' }]

  return {
    business, from, to, shops: branches.map((b) => b.name).join(', '),
    sections: [
      {
        title: 'Profit and loss', columns: [{ label: 'Item' }, amount],
        rows: [
          ['Total sales', f.total], ['VAT included', -f.vat], ['Sales without VAT', f.revenue], ['Cost of goods sold', -f.cost],
          ['Gross profit', f.grossProfit], ['Expenses', -f.expenses], ['Net profit', f.netProfit],
          ['Discounts given', f.discounts], ['Sold on credit', f.credit], ['Refunded sales (not counted above)', f.refunds],
        ],
      },
      { title: 'Sales over time', columns: [{ label: 'Period' }, amount], rows: salesOverTime(sales, from, to).map((r) => [r.label, r.amount]) },
      { title: 'Payment methods', columns: [{ label: 'Method' }, { label: 'Payments', kind: 'number' }, { label: 'Amount (USD)', kind: 'money' }], rows: grouped(byMethod(sales)) },
      { title: 'Best sellers', columns: rankColumns, rows: ranks.filter((r) => r.units > 0).slice(0, 50).map((r) => [r.name, r.units, r.revenue]) },
      { title: 'Slow movers', columns: rankColumns, rows: [...ranks].sort((a, b) => a.units - b.units).slice(0, 50).map((r) => [r.name, r.units, r.revenue]) },
      { title: 'Sales by cashier', columns: [{ label: 'Cashier' }, count, amount], rows: grouped(byCashier(sales)) },
      { title: 'Sales by shop', columns: [{ label: 'Shop' }, count, amount], rows: grouped(byBranch(sales, branchName)) },
      { title: 'Expenses', columns: [{ label: 'Category' }, { label: 'Entries', kind: 'number' }, amount], rows: grouped(byExpense(entries)) },
      {
        title: 'Tax summary', columns: [{ label: 'Item' }, amount],
        rows: [['Sales including VAT', f.total], ['VAT collected', f.vat], ['Sales without VAT', f.revenue]],
      },
      {
        title: 'Stock valuation (today)',
        columns: [{ label: 'Product' }, { label: 'In stock', kind: 'number' }, { label: 'At cost', kind: 'money' }, { label: 'At selling price', kind: 'money' }],
        rows: [...valuation, ['Total', column(valuation, 1), column(valuation, 2), column(valuation, 3)]],
      },
      {
        title: 'Customer debts (today)', columns: [{ label: 'Customer' }, { label: 'Phone' }, { label: 'Owes', kind: 'money' }],
        rows: data.customers.filter((c) => c.balance > 0).sort((a, b) => b.balance - a.balance).map((c) => [c.name, c.phone, c.balance]),
      },
      {
        title: 'Transactions',
        columns: [{ label: 'Date' }, { label: 'Receipt' }, { label: 'Shop' }, { label: 'Cashier' }, { label: 'Customer' }, { label: 'Status' }, { label: 'Total', kind: 'money' }],
        rows: sales.map((s) => [dateTime(s.created_at), receiptNumber(s.id), branchName(s.branch_id), s.cashier_name, s.customer_name, s.status.replace('_', ' '), s.total]),
      },
    ],
  }
}

export async function toPdf(report: Report): Promise<Blob> {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
  const doc = new jsPDF({ unit: 'pt', format: 'a4' })
  const margin = 40
  doc.setFont('helvetica', 'bold').setFontSize(16).setTextColor('#1B2A41').text(report.business, margin, 50)
  doc.setFont('helvetica', 'normal').setFontSize(10)
  doc.text(`Shops: ${report.shops}`, margin, 68, { maxWidth: 515 })
  doc.text(`Period: ${report.from} to ${report.to}    Generated: ${isoDate(new Date())}    ${APP_NAME}`, margin, 94)

  let y = 120
  for (const section of report.sections) {
    if (section.rows.length === 0) continue
    if (y > 720) {
      doc.addPage()
      y = 50
    }
    doc.setFont('helvetica', 'bold').setFontSize(11).setTextColor('#1B2A41').text(section.title, margin, y)
    autoTable(doc, {
      startY: y + 8,
      margin: { left: margin, right: margin },
      styles: { fontSize: 8, textColor: '#1B2A41' },
      headStyles: { fillColor: '#1B2A41', textColor: '#FFFFFF' },
      alternateRowStyles: { fillColor: '#FFFAF5' },
      columnStyles: Object.fromEntries(section.columns.map((c, i) => [i, { halign: c.kind ? 'right' as const : 'left' as const }])),
      head: [section.columns.map((c) => c.label)],
      body: section.rows.map((row) => row.map((cell, i) => formatCell(cell, section.columns[i].kind))),
    })
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 30
  }
  return doc.output('blob')
}

/** One sheet per section. Typed text is stored as text, so it can never run as a formula. */
export const excelSheets = (report: Report) =>
  report.sections.map((section) => ({
    sheet: section.title.replace(/[()]/g, '').slice(0, 31),
    data: [
      section.columns.map((c) => ({ value: c.label, type: String, fontWeight: 'bold' as const })),
      ...section.rows.map((row) => row.map((value, i) => (typeof value === 'number'
        ? { value, type: Number, format: section.columns[i].kind === 'money' ? '#,##0.00' : '#,##0.###' }
        : { value, type: String }))),
    ],
    columns: section.columns.map(() => ({ width: 24 })),
  }))

export async function toExcel(report: Report): Promise<Blob> {
  const { default: writeExcel } = await import('write-excel-file/browser')
  return writeExcel(excelSheets(report)).toBlob()
}

export function download(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
