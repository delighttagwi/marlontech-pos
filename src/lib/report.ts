import { APP_NAME } from '../config'
import { isoDate, money } from './format'
import { financials } from './stats'
import type { ShopData } from './types'

export interface ReportRow {
  date: Date
  type: 'SALE' | 'PURCHASE ORDER' | 'EXPENSE'
  description: string
  reference: string
  income: number
  expense: number
}

export interface Report {
  email: string
  from: string
  to: string
  rows: ReportRow[]
  totals: ReturnType<typeof financials>
}

/** `from` and `to` are local calendar dates (YYYY-MM-DD); both days are included in full. */
export function buildReport(data: ShopData, email: string, from: string, to: string): Report {
  const start = new Date(`${from}T00:00:00`).getTime()
  const end = new Date(`${to}T23:59:59.999`).getTime()
  const inRange = (row: { created_at: string }) => {
    const time = new Date(row.created_at).getTime()
    return time >= start && time <= end
  }
  const sales = data.sales.filter(inRange)
  const purchaseOrders = data.purchaseOrders.filter(inRange)
  const expenses = data.expenses.filter(inRange)
  const batchCodes = new Map(data.batches.map((b) => [b.id, b.batch_code]))

  const rows: ReportRow[] = [
    ...sales.map((s) => ({
      date: new Date(s.created_at), type: 'SALE' as const, description: s.product_name,
      reference: s.customer_name, income: s.total_price, expense: 0,
    })),
    ...purchaseOrders.map((p) => ({
      date: new Date(p.created_at), type: 'PURCHASE ORDER' as const, description: p.product_name,
      reference: batchCodes.get(p.batch_id) ?? '', income: 0, expense: p.total_cost,
    })),
    ...expenses.map((e) => ({
      date: new Date(e.created_at), type: 'EXPENSE' as const, description: e.title,
      reference: e.category, income: 0, expense: e.amount,
    })),
  ].sort((a, b) => b.date.getTime() - a.date.getTime())

  return { email, from, to, rows, totals: financials(sales, purchaseOrders, expenses) }
}

/** Quotes text, and stops spreadsheets from running typed text as a formula. */
export function csvText(value: string) {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}

export function toCsv({ email, from, to, rows, totals }: Report): string {
  const lines = [
    [APP_NAME.toUpperCase()],
    ['FINANCIAL & ACCOUNTING STATEMENT'],
    ['Account Email', csvText(email)],
    ['Statement Period', `${from} to ${to}`],
    ['Generated On', isoDate(new Date())],
    [],
    ['EXECUTIVE FINANCIAL SUMMARY'],
    ['Metric', 'Amount ($)', 'Notes'],
    ['Gross Sales Revenue', totals.revenue.toFixed(2), 'Total sales income'],
    ['Stock Purchase Orders', totals.stockCosts.toFixed(2), 'Batch stock purchases'],
    ['Operating Expenses', totals.operatingExpenses.toFixed(2), 'Daily/Monthly/Misc expenses'],
    ['Total Costs & Expenses', totals.totalExpenses.toFixed(2), 'Purchase orders + operating expenses'],
    ['Net Profit / Loss', totals.netProfit.toFixed(2), 'Revenue minus total costs'],
    ['Profit Margin (%)', `${totals.margin.toFixed(1)}%`, 'Net profit percentage'],
    [],
    ['ITEMIZED ACCOUNTING TRANSACTIONS & EXPENSES'],
    ['Date', 'Type', 'Description', 'Ref / Customer', 'Revenue ($)', 'Expense ($)'],
    ...rows.map((r) => [
      isoDate(r.date), r.type, csvText(r.description), csvText(r.reference), r.income.toFixed(2), r.expense.toFixed(2),
    ]),
    ['TOTALS', `${rows.length} records`, '', '', totals.revenue.toFixed(2), totals.totalExpenses.toFixed(2)],
  ]
  // The byte order mark makes Excel read the file as UTF-8.
  return '\uFEFF' + lines.map((line) => line.join(',')).join('\r\n') + '\r\n'
}

export async function toPdf({ email, from, to, rows, totals }: Report): Promise<Blob> {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
  const doc = new jsPDF({ unit: 'pt', format: 'a4' })
  const margin = 40

  doc.setFont('helvetica', 'bold').setFontSize(16).setTextColor('#A9573D').text(APP_NAME, margin, 50)
  doc.setFontSize(10).setTextColor('#6F655D').text('FINANCIAL & ACCOUNTING STATEMENT', margin, 67)
  doc.setFont('helvetica', 'normal').setTextColor('#1F1A17')
  doc.text(`Account: ${email}`, margin, 92)
  doc.text(`Period: ${from} to ${to}`, margin, 107)
  doc.text(`Generated: ${isoDate(new Date())}`, margin, 122)

  autoTable(doc, {
    startY: 138,
    margin: { left: margin, right: margin },
    theme: 'grid',
    styles: { fontSize: 10, lineColor: '#F0DED4', textColor: '#1F1A17' },
    columnStyles: { 1: { halign: 'right' } },
    body: [
      ['Gross sales revenue', money(totals.revenue)],
      ['Stock purchase orders', money(totals.stockCosts)],
      ['Operating expenses', money(totals.operatingExpenses)],
      ['Total expenses', money(totals.totalExpenses)],
      [`Net profit / loss (${totals.margin.toFixed(1)}%)`, money(totals.netProfit)],
    ],
    didParseCell: ({ row, cell }) => {
      if (row.index === 4) cell.styles.fontStyle = 'bold'
    },
  })

  autoTable(doc, {
    margin: { left: margin, right: margin },
    styles: { fontSize: 8, textColor: '#1F1A17' },
    headStyles: { fillColor: '#A9573D', textColor: '#FFFFFF' },
    footStyles: { fillColor: '#F6E7E1', textColor: '#1F1A17' },
    alternateRowStyles: { fillColor: '#FBF6F3' },
    columnStyles: { 4: { halign: 'right' }, 5: { halign: 'right' } },
    showFoot: 'lastPage',
    head: [['Date', 'Type', 'Description', 'Ref / Customer', 'Income', 'Expense']],
    body: rows.map((r) => [
      isoDate(r.date), r.type, r.description, r.reference,
      r.income ? money(r.income) : '-', r.expense ? money(r.expense) : '-',
    ]),
    foot: [[`Totals (${rows.length})`, '', '', '', money(totals.revenue), money(totals.totalExpenses)]],
  })
  return doc.output('blob')
}

export function download(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
