import { APP_NAME } from '../config'

export const Setup = () => (
  <main className="auth">
    <h1>{APP_NAME}</h1>
    <section className="card">
      <h2>Connect Supabase</h2>
      <p>Copy <code>.env.example</code> to <code>.env.local</code>, fill in your project URL and anon key, then restart the
        app. The steps are in <code>README.md</code>.</p>
    </section>
  </main>
)
