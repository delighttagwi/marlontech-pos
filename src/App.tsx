import { useEffect, type ReactNode } from 'react'
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import { Layout } from './components/Layout'
import { AccountProvider, useAccount } from './context/account'
import { useAuth } from './context/auth'
import { PlatformProvider } from './context/platform'
import { ShopProvider, useShop } from './context/shop'
import { connectApp } from './lib/native'
import type { Permission } from './lib/types'
import { Customers } from './pages/Customers'
import { Dashboard } from './pages/Dashboard'
import { Finance } from './pages/Finance'
import { PaymentReturn } from './pages/PaymentReturn'
import { PointOfSale } from './pages/PointOfSale'
import { Products } from './pages/Products'
import { Reports } from './pages/Reports'
import { Settings } from './pages/Settings'
import { SignIn } from './pages/SignIn'
import { Staff } from './pages/Staff'
import { Suppliers } from './pages/Suppliers'
import { SystemAdmin } from './pages/SystemAdmin'

function Only({ permission, children }: { permission: Permission; children: ReactNode }) {
  return useShop().can(permission) ? children : <Navigate to="/" replace />
}

export function App() {
  const { user, loading } = useAuth()
  const navigate = useNavigate()
  useEffect(() => connectApp(() => navigate('/payment/return', { replace: true })), [navigate])
  if (loading) return <p className="empty">Loading…</p>
  if (!user) {
    return (
      <Routes>
        <Route path="/register" element={<SignIn key="register" mode="register" />} />
        <Route path="*" element={<SignIn key="sign-in" mode="sign-in" />} />
      </Routes>
    )
  }
  return (
    <PlatformProvider key={user.id}>
      <Routes>
        <Route path="/system" element={<SystemAdmin user={user} />} />
        <Route path="/payment/return" element={<PaymentReturn />} />
        <Route path="*" element={<AccountProvider user={user}><Shop /></AccountProvider>} />
      </Routes>
    </PlatformProvider>
  )
}

function Shop() {
  const { branch } = useAccount()
  return (
    <ShopProvider key={branch.id}>{/* starts clean when another shop is opened */}
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Dashboard />} />
          <Route path="/pos" element={<PointOfSale />} />
          <Route path="/products" element={<Products />} />
          <Route path="/customers" element={<Customers />} />
          <Route path="/suppliers" element={<Only permission="purchases"><Suppliers /></Only>} />
          <Route path="/finance" element={<Finance />} />
          <Route path="/reports" element={<Only permission="reports"><Reports /></Only>} />
          <Route path="/staff" element={<Only permission="admin"><Staff /></Only>} />
          <Route path="/settings" element={<Settings />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </ShopProvider>
  )
}
