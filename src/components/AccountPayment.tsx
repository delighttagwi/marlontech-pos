import { useState } from 'react'
import { useShop } from '../context/shop'
import { useToast } from '../context/toast'
import { toUsd } from '../lib/cart'
import { useForm } from '../lib/form'
import { money } from '../lib/format'
import { METHODS, type Currency, type MoneyEntry } from '../lib/types'
import { Modal } from './Modal'

/** Method, currency and amount, used wherever money is recorded. */
export function MoneyFields({ field, cashOnly }: { field: ReturnType<typeof useForm<MoneyForm>>['field']; cashOnly?: boolean }) {
  const { business } = useShop()
  return (
    <div className="columns">
      {!cashOnly && <label>Paid with<select {...field('method')}>{Object.entries(METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>}
      {business.zig_rate > 0 && <label>Currency<select {...field('currency')}><option>USD</option><option>ZiG</option></select></label>}
      <label>Amount<input type="number" inputMode="decimal" min="0.01" step="0.01" required {...field('amount')} /></label>
    </div>
  )
}
export type MoneyForm = { method: string; currency: string; amount: string; description: string; category: string }
export const emptyMoney: MoneyForm = { method: 'cash', currency: 'USD', amount: '', description: '', category: '' }

interface Props {
  kind: Extract<MoneyEntry['kind'], 'customer_payment' | 'supplier_payment'>
  party: { id: string; name: string; balance: number }
  onClose: () => void
  onSaved?: () => void
}

/** A payment from a customer who owes money, or to a supplier who is owed it. */
export function AccountPayment({ kind, party, onClose, onSaved }: Props) {
  const { branch, business, save } = useShop()
  const notify = useToast()
  const [id] = useState(() => crypto.randomUUID())
  const { form, field } = useForm<MoneyForm>({ ...emptyMoney, amount: party.balance > 0 ? party.balance.toFixed(2) : '' })
  const customer = kind === 'customer_payment'
  const left = party.balance - toUsd(Number(form.amount), form.currency as Currency, business.zig_rate)

  return (
    <Modal title={customer ? `Payment from ${party.name}` : `Pay ${party.name}`} submitLabel="Record payment" onClose={onClose} onSubmit={async () => {
      const result = await save('record_money', {
        ...form, id, kind, branch_id: branch.id, amount: Number(form.amount), [customer ? 'customer_id' : 'supplier_id']: party.id,
      })
      notify(result === 'saved' ? 'Payment recorded.' : 'Payment saved on this device until internet returns.')
      onSaved?.()
    }}>
      <p>{customer ? 'Owes' : 'You owe'} {money(party.balance)}</p>
      <MoneyFields field={field} />
      <label>Note<input {...field('description')} /></label>
      <p className="muted">Left after this: {money(left)}</p>
    </Modal>
  )
}
