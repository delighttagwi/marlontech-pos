import { CURRENCY } from '../config'

export const money = (value: number) =>
  `${value < 0 ? '-' : ''}${CURRENCY}${Math.abs(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

export const dateTime = (iso: string) =>
  new Date(iso).toLocaleString('en-US', {
    month: 'short', day: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  })

/** Local calendar date as YYYY-MM-DD, the format date inputs use. */
export const isoDate = (date: Date) =>
  [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')

export const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`

export const errorMessage = (error: unknown) =>
  error && typeof error === 'object' && 'message' in error ? String(error.message) : 'Something went wrong.'
