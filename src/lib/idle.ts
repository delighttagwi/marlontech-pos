import { useEffect } from 'react'
import { signOut } from './api'

/** Signs out after a period without input, but never offline: nobody could sign back in. */
export function useIdleSignOut(minutes: number) {
  useEffect(() => {
    let last = Date.now()
    const touch = () => { last = Date.now() }
    const events = ['pointerdown', 'keydown', 'scroll'] as const
    events.forEach((e) => window.addEventListener(e, touch, { passive: true }))
    const timer = window.setInterval(() => {
      if (navigator.onLine && Date.now() - last > minutes * 60_000) void signOut()
    }, 15_000)
    return () => {
      events.forEach((e) => window.removeEventListener(e, touch))
      window.clearInterval(timer)
    }
  }, [minutes])
}
