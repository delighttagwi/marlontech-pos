export interface Product {
  id: string
  name: string
  category: string
  cost_price: number
  selling_price: number
  stock_quantity: number
  image_path: string | null
}

export interface Batch {
  id: string
  batch_name: string
  batch_code: string
  supplier_name: string
  notes: string
  created_at: string
}

export interface PurchaseOrder {
  id: string
  batch_id: string
  product_id: string
  product_name: string
  quantity: number
  unit_cost: number
  total_cost: number
  created_at: string
}

export interface Sale {
  id: string
  product_id: string
  product_name: string
  quantity: number
  unit_price: number
  total_price: number
  customer_name: string
  created_at: string
}

export const EXPENSE_CATEGORIES = ['Daily Expenses', 'Monthly Expenses', 'Miscellaneous'] as const
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number]

export interface Expense {
  id: string
  category: ExpenseCategory
  title: string
  amount: number
  created_at: string
}

export interface Subscription {
  trial_end: string
  plan_type: 'FREE' | 'PRO'
  plan_expiry: string | null
}

export interface ShopData {
  products: Product[]
  batches: Batch[]
  purchaseOrders: PurchaseOrder[]
  sales: Sale[]
  expenses: Expense[]
  subscription: Subscription | null
}
