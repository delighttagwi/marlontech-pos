// Licence packages with their starting prices. The current prices are in the licence_prices table,
// and the checkout function always charges those. The app shows these only until it has loaded them.
export const PLANS = [
  { months: 1, label: 'Monthly', price: 3 },
  { months: 3, label: '3 months', price: 9 },
  { months: 6, label: '6 months', price: 18 },
  { months: 12, label: 'Annual', price: 36 },
] as const
export const PLAN_CURRENCY = 'USD'
