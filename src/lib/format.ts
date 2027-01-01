import { CURRENCY } from '../config'
import type { Currency } from './types'

const digits = { minimumFractionDigits: 2, maximumFractionDigits: 2 }

export const money = (value: number) =>
  `${value < 0 ? '-' : ''}${CURRENCY}${Math.abs(value).toLocaleString('en-US', digits)}`

export const cash = (value: number, currency: Currency) =>
  currency === 'USD' ? money(value) : `ZiG ${value.toLocaleString('en-US', digits)}`

export const quantity = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 3 })

export const dateTime = (iso: string) =>
  new Date(iso).toLocaleString('en-US', {
    month: 'short', day: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  })

/** Local calendar date as YYYY-MM-DD, the format date inputs use. */
export const isoDate = (date: Date) =>
  [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')

export const daysAgo = (days: number) => {
  const date = new Date()
  date.setDate(date.getDate() - days)
  return isoDate(date)
}

export const plural = (count: number, word: string) => `${quantity(count)} ${word}${count === 1 ? '' : 's'}`

/** Short and the same online or offline, because the till creates the id. */
export const receiptNumber = (saleId: string) => saleId.slice(0, 8).toUpperCase()

export const errorMessage = (error: unknown) =>
  error && typeof error === 'object' && 'message' in error ? String(error.message) : 'Something went wrong.'
