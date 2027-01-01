import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { errorMessage } from '../lib/format'

interface Props {
  title: string
  onClose: () => void
  children: ReactNode
  submitLabel?: string
  /** Throw to keep the dialog open and show the message. */
  onSubmit?: () => Promise<void>
}

export function Modal({ title, onClose, children, submitLabel, onSubmit }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy || !onSubmit) return
    setBusy(true)
    setError(null)
    try {
      await onSubmit()
      onClose()
    } catch (e) {
      setError(errorMessage(e))
      setBusy(false)
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) onClose()
      }}
    >
      <form onSubmit={submit}>
        <h2>{title}</h2>
        {children}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions">
          <button type="button" className="text" onClick={onClose} disabled={busy}>
            {onSubmit ? 'Cancel' : 'Close'}
          </button>
          {onSubmit && <button className="primary" disabled={busy}>{busy ? 'Saving…' : submitLabel}</button>}
        </div>
      </form>
    </dialog>
  )
}
