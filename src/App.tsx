import { Navigate, Route, Routes } from 'react-router-dom'
import { Layout } from './components/Layout'
import { useAuth } from './context/auth'
import { ShopProvider } from './context/shop'
import { Batches } from './pages/Batches'
import { Home } from './pages/Home'
import { PaymentReturn } from './pages/PaymentReturn'
import { Products } from './pages/Products'
import { Sales } from './pages/Sales'
import { SignIn } from './pages/SignIn'
import { Stats } from './pages/Stats'

export function App() {
  const { user, loading } = useAuth()
  if (loading) return <p className="empty">Loading…</p>

  if (!user) {
    return (
      <Routes>
        <Route path="/register" element={<SignIn key="register" mode="register" />} />
        <Route path="*" element={<SignIn key="sign-in" mode="sign-in" />} />
      </Routes>
    )
  }

  // The key gives each account a fresh store, so no data carries over on a switch.
  return (
    <ShopProvider key={user.id} user={user}>
      <Routes>
        <Route path="/payment/return" element={<PaymentReturn />} />
        <Route element={<Layout />}>
          <Route index element={<Home />} />
          <Route path="products" element={<Products />} />
          <Route path="batches" element={<Batches />} />
          <Route path="sales" element={<Sales />} />
          <Route path="stats" element={<Stats />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </ShopProvider>
  )
}
