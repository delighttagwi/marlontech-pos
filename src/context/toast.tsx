import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react'

type Notify = (message: string, kind?: 'info' | 'error') => void
const ToastContext = createContext<Notify>(() => {})

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ message: string; kind: 'info' | 'error' } | null>(null)
  const timer = useRef<number>(undefined)

  const notify = useCallback<Notify>((message, kind = 'info') => {
    window.clearTimeout(timer.current)
    setToast({ message, kind })
    timer.current = window.setTimeout(() => setToast(null), 4500)
  }, [])

  return (
    <ToastContext value={notify}>
      {children}
      <div className="toast-area" role="status" aria-live="polite">
        {toast && <div className={`toast ${toast.kind}`}>{toast.message}</div>}
      </div>
    </ToastContext>
  )
}

export const useToast = () => useContext(ToastContext)
