export type Role = 'owner' | 'admin' | 'manager' | 'cashier'
export const PERMISSIONS = {
  discount: 'Give discounts and change prices',
  refund: 'Approve refunds',
  inventory: 'Manage products and stock',
  purchases: 'Manage suppliers and purchases',
  finance: 'Manage expenses, credit limits and shifts',
  reports: 'See all sales, profit and reports',
} as const
/** 'admin' (business settings and staff) comes only with the owner and admin roles. */
export type Permission = keyof typeof PERMISSIONS | 'admin'

export interface Business {
  id: string
  name: string
  business_type: string
  phone: string
  address: string
  zig_rate: number
  vat_rate: number
  vat_inclusive: boolean
  loyalty_rate: number
  receipt_footer: string
  session_minutes: number
}

export interface Branch {
  id: string
  business_id: string
  name: string
  address: string
  phone: string
  active: boolean
}

export interface Member {
  id: string
  business_id: string
  user_id: string | null
  email: string
  full_name: string
  role: Role
  permissions: string[]
  active: boolean
  member_branches?: { branch_id: string }[]
}

export interface Licence {
  business_id: string
  activation_key: string
  trial_end: string
  expires_at: string | null
  suspended: boolean
}

/** One business the signed-in person belongs to. */
export interface Account {
  business: Business
  member: Member
  licence: Licence | null
  branches: Branch[]
  /** Ids of the branches this person may open. */
  openable: string[]
}

export interface Product {
  id: string
  name: string
  code: string
  barcode: string
  category: string
  selling_price: number
  taxable: boolean
  low_stock: number
  image_path: string | null
  /** Missing for people who may not see buying prices. */
  cost_price?: number
}

export interface Customer {
  id: string
  name: string
  phone: string
  email: string
  address: string
  credit_limit: number
  balance: number
  points: number
}

export interface Supplier {
  id: string
  name: string
  phone: string
  email: string
  address: string
  balance: number
}

export const METHODS = { cash: 'Cash', ecocash: 'EcoCash', innbucks: 'InnBucks', omari: 'Omari', bank: 'Bank transfer' } as const
export type Method = keyof typeof METHODS
export type Currency = 'USD' | 'ZiG'

export interface Payment {
  method: Method
  currency: Currency
  amount: number
}

export interface SaleItem {
  product_id: string
  product_name: string
  quantity: number
  unit_price: number
  total: number
}

export interface Sale {
  id: string
  branch_id: string
  customer_id: string | null
  customer_name: string
  subtotal: number
  discount: number
  vat: number
  vat_rate: number
  total: number
  credit: number
  status: 'completed' | 'refund_requested' | 'refunded'
  refund_reason: string
  review_note: string
  cashier_name: string
  created_at: string
  sale_items: SaleItem[]
  sale_payments: (Payment & { amount_usd: number })[]
  /** Null for people who may not see profit. */
  sale_costs: { cost: number } | null
  /** True while the sale is only on this device. */
  pending?: boolean
}

export interface MoneyEntry {
  id: string
  branch_id: string
  kind: 'expense' | 'cash_in' | 'cash_out' | 'refund' | 'customer_payment' | 'supplier_payment'
  direction: 1 | -1
  category: string
  description: string
  method: Method
  currency: Currency
  amount: number
  amount_usd: number
  customer_id: string | null
  supplier_id: string | null
  user_name: string
  created_at: string
  pending?: boolean
}

export interface Purchase {
  id: string
  branch_id: string
  supplier_id: string | null
  supplier_name: string
  reference: string
  notes: string
  total: number
  created_at: string
  purchase_items: { product_id: string; product_name: string; quantity: number; unit_cost: number }[]
}

export interface Shift {
  id: string
  branch_id: string
  user_id: string | null
  cashier_name: string
  opening_usd: number
  opening_zig: number
  expected_usd: number | null
  expected_zig: number | null
  counted_usd: number | null
  counted_zig: number | null
  note: string
  opened_at: string
  closed_at: string | null
}

export interface StockMovement {
  id: string
  product_name: string
  change: number
  kind: string
  note: string
  created_at: string
}

export interface StockRow {
  branch_id: string
  product_id: string
  quantity: number
}

/** What a shop keeps loaded, and keeps on the device for working offline. */
export interface ShopData {
  products: Product[]
  customers: Customer[]
  suppliers: Supplier[]
  stock: StockRow[]
  /** Recent activity of the open shop, newest first. */
  sales: Sale[]
  money: MoneyEntry[]
  purchases: Purchase[]
  shifts: Shift[]
}
