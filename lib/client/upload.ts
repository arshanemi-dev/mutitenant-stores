'use client'

import { api, ApiClientError } from './api'

/**
 * Uploads one photo: ask for a ticket → PUT the file (straight to R2, or to this app) → finish.
 * The Content-Type sent must match the ticket (it is part of the R2 signature).
 */
export async function uploadPhoto<T = any>(storeSlug: string, file: File, ticket: { kind: 'product_image' | 'logo' | 'hero'; productId?: string; galleryId?: string }): Promise<T> {
  const contentType = file.type || 'image/jpeg'
  const t = await api<{ uploadUrl: string; confirmUrl: string | null }>(`/api/admin/${storeSlug}/uploads`, { body: { ...ticket, bytes: file.size, contentType } })
  let res: Response
  try {
    res = await fetch(t.uploadUrl, { method: 'PUT', body: file, headers: { 'Content-Type': contentType } })
  } catch {
    throw new ApiClientError('Upload failed. Check your internet connection and try again.', 0)
  }
  if (t.confirmUrl) {
    if (!res.ok) throw new ApiClientError('The photo could not be sent to storage. Please try again.', res.status)
    return api<T>(t.confirmUrl, { body: {} })
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiClientError(data.error ?? 'Upload failed', res.status, data.code)
  return data as T
}
