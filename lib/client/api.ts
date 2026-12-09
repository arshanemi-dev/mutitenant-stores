'use client'

// One fetch helper for every form: JSON in/out, readable errors, field errors for the form.
export class ApiClientError extends Error {
  constructor(message: string, public status: number, public code?: string, public fields?: Record<string, string>) {
    super(message)
  }
}

export async function api<T = any>(url: string, init: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  let res: Response
  try {
    res = await fetch(url, {
      method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
      headers: init.body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: init.signal,
      credentials: 'same-origin',
    })
  } catch {
    throw new ApiClientError('No internet connection. Please check and try again.', 0)
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiClientError(data.error ?? `Request failed (${res.status})`, res.status, data.code, data.fields)
  return data as T
}

export const fieldErrors = (e: unknown): Record<string, string> => (e instanceof ApiClientError && e.fields) || {}
export const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong')
