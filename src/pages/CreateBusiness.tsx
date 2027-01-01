import { useState, type FormEvent } from 'react'
import type { AppUser } from '../context/auth'
import { rpc, signOut } from '../lib/api'
import { useForm } from '../lib/form'
import { errorMessage } from '../lib/format'

const TYPES = ['Small shop', 'Supermarket', 'Pharmacy', 'Restaurant', 'Wholesaler', 'Boutique', 'Hardware', 'Other']

/** The first thing a new person sees: their business, then its shops. */
export function CreateBusiness({ user, onDone }: { user: AppUser; onDone: () => Promise<void> }) {
  const [step, setStep] = useState<1 | 2>(1)
  const { form, field } = useForm({ name: '', business_type: TYPES[0], owner_name: '', phone: '', address: '' })
  const [shops, setShops] = useState([{ name: 'Main shop', address: '' }])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const change = (index: number, changes: Partial<(typeof shops)[0]>) =>
    setShops(shops.map((s, i) => (i === index ? { ...s, ...changes } : s)))

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (step === 1) return setStep(2)
    const names = shops.map((s) => s.name.trim().toLowerCase())
    if (new Set(names).size < names.length) return setError('Give each shop a different name.')
    setBusy(true)
    setError(null)
    try {
      await rpc('create_business', { p: { ...form, branches: shops } })
      await onDone()
    } catch (e) {
      setError(errorMessage(e))
      setBusy(false)
    }
  }

  return (
    <main className="auth">
      <img src="/icon.svg" alt="" width="72" height="72" />
      <h1>{step === 1 ? 'Create your business' : 'Add your shops'}</h1>
      <p className="muted">Step {step} of 2 · {user.email}</p>
      <form className="card" onSubmit={submit}>
        {step === 1 ? (
          <>
            <label>Business name<input required autoFocus {...field('name')} /></label>
            <label>Type of business<select {...field('business_type')}>{TYPES.map((t) => <option key={t}>{t}</option>)}</select></label>
            <label>Your name<input autoComplete="name" {...field('owner_name')} /></label>
            <label>Phone<input type="tel" autoComplete="tel" {...field('phone')} /></label>
            <label>Address<input {...field('address')} /></label>
          </>
        ) : (
          <>
            {shops.map((shop, i) => (
              <fieldset key={i}>
                <legend>Shop {i + 1}</legend>
                <label>Shop name<input required value={shop.name} onChange={(e) => change(i, { name: e.target.value })} /></label>
                <label>Address<input value={shop.address} onChange={(e) => change(i, { address: e.target.value })} /></label>
                {shops.length > 1 && <button type="button" className="danger text" onClick={() => setShops(shops.filter((_, j) => j !== i))}>Remove</button>}
              </fieldset>
            ))}
            <button type="button" onClick={() => setShops([...shops, { name: '', address: '' }])}>+ Add another shop</button>
          </>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions">
          {step === 2 && <button type="button" className="text" disabled={busy} onClick={() => setStep(1)}>Back</button>}
          <button className="primary" disabled={busy}>{busy ? 'Creating…' : step === 1 ? 'Next' : 'Create business'}</button>
        </div>
      </form>
      <div className="card">
        <p><strong>Joining someone else's business?</strong></p>
        <p className="muted">Ask the owner to add {user.email} under Employees, then check again.</p>
        <button type="button" onClick={onDone}>Check again</button>
      </div>
      <button className="danger text" onClick={signOut}>Sign out</button>
    </main>
  )
}
