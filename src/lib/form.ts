import { useState } from 'react'

/** Text form state. `field('name')` gives an input its value and onChange. */
export function useForm<T extends Record<string, string>>(initial: T | (() => T)) {
  const [form, setForm] = useState(initial)
  const set = (changes: Partial<T>) => setForm((old) => ({ ...old, ...changes }))
  const field = (key: keyof T & string) => ({
    value: form[key],
    onChange: (e: { target: { value: string } }) => set({ [key]: e.target.value } as Partial<T>),
  })
  return { form, set, field }
}
