'use client'

import { useCallback, useState } from 'react'
import { api, errorText, fieldErrors } from './api'

// Tiny form helper: values, per-field errors from the server, a busy flag, and a submit wrapper.
export function useForm<T extends Record<string, any>>(initial: T) {
  const [values, setValues] = useState<T>(initial)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(false)

  const set = useCallback(<K extends keyof T>(key: K, value: T[K]) => {
    setValues((v) => ({ ...v, [key]: value }))
    setErrors((e) => (e[key as string] ? { ...e, [key as string]: '' } : e))
    setDirty(true)
  }, [])

  /** Bind an <Input>: value + onChange + error. */
  const bind = (key: keyof T & string) => ({
    value: String(values[key] ?? ''),
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => set(key, e.target.value as T[typeof key]),
    error: errors[key],
  })

  async function submit<R>(url: string, payload: unknown, method = 'POST'): Promise<R | null> {
    setBusy(true); setError(''); setErrors({})
    try {
      const r = await api<R>(url, { method, body: payload })
      setDirty(false)
      return r
    } catch (e) {
      setError(errorText(e)); setErrors(fieldErrors(e))
      return null
    } finally { setBusy(false) }
  }

  return { values, setValues, set, bind, errors, setErrors, error, setError, busy, setBusy, dirty, submit }
}
