import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { APP_NAME, APP_TAGLINE, COMPANY } from '../config'
import { errorMessage } from '../lib/format'
import { supabase } from '../lib/supabase'

export function SignIn({ mode }: { mode: 'sign-in' | 'register' }) {
  const registering = mode === 'register'
  const [params] = useSearchParams() // staff invitations carry the address
  const [email, setEmail] = useState(params.get('email') ?? '')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    setMessage(null)
    if (registering && password !== confirm) return setError('Passwords do not match.')
    setBusy(true)
    try {
      const credentials = { email: email.trim(), password }
      const { data, error } = registering
        ? await supabase.auth.signUp(credentials)
        : await supabase.auth.signInWithPassword(credentials)
      if (error) throw error
      if (!data.session) setMessage('Check your email for a link to confirm your account, then sign in.')
    } catch (e) {
      setError(errorMessage(e))
    }
    setBusy(false)
  }

  return (
    <main className="auth">
      <img src="/icon.svg" alt="" width="72" height="72" />
      <h1>{APP_NAME}</h1>
      <p className="muted">{APP_TAGLINE}</p>
      <form className="card" onSubmit={submit}>
        <h2>{registering ? 'Create account' : 'Sign in'}</h2>
        {registering && <p className="muted">New businesses get a free 3-day trial. If your employer added you, use the email address they gave your role to.</p>}
        <label>Email address
          <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>Password
          <input type="password" required minLength={registering ? 6 : undefined} value={password}
            autoComplete={registering ? 'new-password' : 'current-password'} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {registering && (
          <label>Confirm password
            <input type="password" required autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </label>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        {message && <p role="status">{message}</p>}
        <button className="primary" disabled={busy}>{busy ? 'Please wait…' : registering ? 'Create account' : 'Sign in'}</button>
      </form>
      {registering ? <Link to="/">Back to sign in</Link> : <Link to="/register">Create account</Link>}
      <p className="muted">Powered by <a href={COMPANY.website}>{COMPANY.name}</a><br />WhatsApp {COMPANY.whatsapp}</p>
    </main>
  )
}
