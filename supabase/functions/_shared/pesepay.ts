// Pesepay client, following https://developers.pesepay.com. Runs only on the server: the keys must never reach a browser.
// Web Crypto only, so the same file runs in Deno and in the Node tests.

const HOSTS = {
  test: 'https://api.test.sandbox.pesepay.com/payments-engine',
  live: 'https://api.pesepay.com/api/payments-engine',
}
export type PesepayMode = keyof typeof HOSTS

const endpoint = (keys: PesepayKeys, path: string) => `${HOSTS[keys.mode]}/v1/payments/${path}`

export interface PesepayKeys {
  mode: PesepayMode
  integrationKey: string
  encryptionKey: string
}

export interface PaymentRequest {
  amount: number
  currencyCode: string
  reason: string
  returnUrl: string
  resultUrl: string
}

const encoder = new TextEncoder()

// Pesepay uses AES-256-CBC, with the first 16 bytes of the key as the IV.
async function loadKey(encryptionKey: string) {
  const bytes = encoder.encode(encryptionKey)
  if (bytes.length !== 32) throw new Error('The Pesepay encryption key must be 32 characters long.')
  const key = await crypto.subtle.importKey('raw', bytes, 'AES-CBC', false, ['encrypt', 'decrypt'])
  return { key, algorithm: { name: 'AES-CBC', iv: bytes.slice(0, 16) } }
}

export async function encrypt(text: string, encryptionKey: string): Promise<string> {
  const { key, algorithm } = await loadKey(encryptionKey)
  const data = new Uint8Array(await crypto.subtle.encrypt(algorithm, key, encoder.encode(text)))
  return btoa(Array.from(data, (b) => String.fromCharCode(b)).join(''))
}

export async function decrypt(base64: string, encryptionKey: string): Promise<string> {
  const { key, algorithm } = await loadKey(encryptionKey)
  const data = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
  return new TextDecoder().decode(await crypto.subtle.decrypt(algorithm, key, data))
}

async function call(keys: PesepayKeys, url: string, body?: unknown): Promise<Record<string, unknown>> {
  const response = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: { authorization: keys.integrationKey, 'content-type': 'application/json' },
    body: body ? JSON.stringify({ payload: await encrypt(JSON.stringify(body), keys.encryptionKey) }) : undefined,
    signal: AbortSignal.timeout(20_000),
  })
  const text = await response.text()
  if (!response.ok) throw new Error(`Pesepay returned ${response.status}: ${text.slice(0, 200)}`)
  const { payload } = JSON.parse(text)
  if (typeof payload !== 'string') throw new Error('Pesepay sent an unexpected response.')
  return JSON.parse(await decrypt(payload, keys.encryptionKey))
}

export async function initiatePayment(keys: PesepayKeys, request: PaymentRequest) {
  const result = await call(keys, endpoint(keys, 'initiate'), {
    amountDetails: { amount: request.amount, currencyCode: request.currencyCode },
    reasonForPayment: request.reason,
    resultUrl: request.resultUrl,
    returnUrl: request.returnUrl,
  })
  const { referenceNumber, redirectUrl } = result
  if (typeof referenceNumber !== 'string' || typeof redirectUrl !== 'string' || !referenceNumber || !redirectUrl) {
    throw new Error('Pesepay did not return a checkout page.')
  }
  return { referenceNumber, redirectUrl }
}

export type PaymentStatus = 'paid' | 'pending' | 'failed'

const FAILED = new Set([
  'AUTHORIZATION_FAILED', 'CANCELLED', 'CLOSED', 'CLOSED_PERIOD_ELAPSED', 'DECLINED', 'ERROR',
  'FAILED', 'INSUFFICIENT_FUNDS', 'REVERSED', 'SERVICE_UNAVAILABLE', 'TERMINATED', 'TIME_OUT',
])

/** Only an explicit SUCCESS counts as paid. Anything unknown stays pending. */
export function toPaymentStatus(transactionStatus: unknown): PaymentStatus {
  if (transactionStatus === 'SUCCESS') return 'paid'
  return FAILED.has(String(transactionStatus)) ? 'failed' : 'pending'
}

/** Paid means Pesepay says SUCCESS for this reference and for the amount that was asked. */
export async function checkPayment(
  keys: PesepayKeys, reference: string, expected: { amount: number; currencyCode: string },
): Promise<PaymentStatus> {
  const result = await call(keys, endpoint(keys, `check-payment?referenceNumber=${encodeURIComponent(reference)}`))
  if (result.referenceNumber !== reference) throw new Error('Pesepay answered for a different payment.')
  const status = toPaymentStatus(result.transactionStatus)
  const { amount, currencyCode } = (result.amountDetails ?? {}) as { amount?: unknown; currencyCode?: unknown }
  if (status === 'paid' && (Number(amount) !== expected.amount || currencyCode !== expected.currencyCode)) {
    throw new Error(`Paid ${amount} ${currencyCode} instead of ${expected.amount} ${expected.currencyCode}.`)
  }
  return status
}
