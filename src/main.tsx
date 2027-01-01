import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { App } from './App'
import { AuthProvider } from './context/auth'
import { ToastProvider } from './context/toast'
import { isApp } from './lib/native'
import { isConfigured } from './lib/supabase'
import { Setup } from './pages/Setup'
import './styles.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isConfigured ? (
      <BrowserRouter>
        <ToastProvider>
          <AuthProvider>
            <App />
          </AuthProvider>
        </ToastProvider>
      </BrowserRouter>
    ) : (
      <Setup />
    )}
  </StrictMode>,
)

// The Android app already carries its files.
if (!isApp && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js')
  })
}
