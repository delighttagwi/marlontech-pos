import { describe, expect, it, vi } from 'vitest'
import { checkPayment } from '../supabase/functions/_shared/pesepay.ts'
import { paymentResult } from '../supabase/functions/_shared/settle.ts'

vi.mock('../supabase/functions/_shared/pesepay.ts', () => ({ checkPayment: vi.fn() }))

const keys = { mode: 'test', integrationKey: '', encryptionKey: '' } as const
type Row = Record<string, unknown>
const row = (reference: string, status: string, minutesAgo: number, changes: Row = {}): Row => ({
  reference, status, user_id: 'me', months: 1, amount: 3, currency: 'USD', created_at: new Date(Date.now() - minutesAgo * 60_000).toISOString(), ...changes,
})

/** The few supabase-js calls the payment code makes, over a list of rows. */
function database(rows: Row[]) {
  const from = () => {
    let found = [...rows]
    let change: Row | undefined
    const finish = () => { if (change) for (const r of found) Object.assign(r, change); return found }
    const query = {
      select: () => query,
      update: (values: Row) => { change = values; return query },
      eq: (k: string, v: unknown) => { found = found.filter((r) => r[k] === v); return query },
      gte: (k: string, v: string) => { found = found.filter((r) => String(r[k]) >= v); return query },
      order: (k: string) => { found.sort((a, b) => String(b[k]).localeCompare(String(a[k]))); return query },
      limit: (n: number) => { found = found.slice(0, n); return query },
      maybeSingle: async () => ({ data: finish()[0] ?? null, error: null }),
      then: (done: (r: unknown) => unknown) => Promise.resolve({ data: finish(), error: null }).then(done),
    }
    return query
  }
  const rpc = vi.fn(async (_: string, { p_reference }: { p_reference: string }) => {
    rows.find((r) => r.reference === p_reference)!.status = 'paid'
    return { error: null }
  })
  return { admin: { from, rpc } as never, rpc }
}
const pesepaySays = (answers: Record<string, 'paid' | 'pending' | 'failed' | Error>) =>
  vi.mocked(checkPayment).mockImplementation(async (_, reference) => {
    const answer = answers[reference]
    if (answer instanceof Error) throw answer
    return answer
  })

describe('the result shown after paying', () => {
  it('is failed for a failed payment, even moments after another one was paid', async () => {
    const rows = [row('OLD', 'paid', 1), row('NEW', 'pending', 0, { months: 3, amount: 9 })]
    const { admin, rpc } = database(rows)
    pesepaySays({ NEW: 'failed' })
    for (const reference of ['NEW', undefined]) {
      expect(await paymentResult(admin, keys, 'me', reference)).toMatchObject({ payment: { reference: 'NEW', status: 'failed', amount: 9 }, confirmed: false })
    }
    expect(rows[1].status).toBe('failed')
    expect(rpc).not.toHaveBeenCalled()
  })
  it('is paid only once Pesepay confirms it, and extends the licence once', async () => {
    const { admin, rpc } = database([row('NEW', 'pending', 0)])
    pesepaySays({ NEW: 'pending' })
    expect(await paymentResult(admin, keys, 'me', 'NEW')).toMatchObject({ payment: { status: 'pending' }, confirmed: false })
    pesepaySays({ NEW: 'paid' })
    expect(await paymentResult(admin, keys, 'me', 'NEW')).toMatchObject({ payment: { status: 'paid' }, confirmed: true })
    expect(await paymentResult(admin, keys, 'me', 'NEW')).toMatchObject({ payment: { status: 'paid' }, confirmed: false })
    expect(rpc).toHaveBeenCalledTimes(1)
  })
  it('stays pending if Pesepay cannot be asked, and never shows another person\'s payment', async () => {
    const { admin } = database([row('NEW', 'pending', 0), row('OTHERS', 'paid', 0, { user_id: 'someone' })])
    pesepaySays({ NEW: new Error('offline') })
    vi.spyOn(console, 'error').mockImplementationOnce(() => {}).mockImplementationOnce(() => {})
    expect(await paymentResult(admin, keys, 'me', 'NEW')).toMatchObject({ payment: { status: 'pending' }, confirmed: false })
    expect(await paymentResult(admin, keys, 'me', 'OTHERS')).toEqual({ payment: null, confirmed: false })
  })
})
