import 'server-only'
import { cache } from 'react'
import { cookies } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { ApiError } from '../api'
import { getDb } from '../db'
import { readSession } from './sessions'
import { panelLoginPath, storeHostOfRequest } from './panelHost'
import type { StoreRow } from '../repos/stores'

// Every route handler and page calls one of these on its first line (plans/04 §5).
// The proxy only routes by host; it is never the security check.

export type PanelUser = {
  id: string; role: 'master_admin' | 'admin'; name: string; email: string; mobile: string | null
  sessionHash: string; stepUpAt: Date | null
}

export const getPanelUser = cache(async (): Promise<PanelUser | null> => {
  // Read the cookie BEFORE opening the database: this marks the page as per-request, so
  // `next build` never pre-renders a panel page (and never needs the database to build).
  await cookies()
  const db = await getDb()
  const s = (await readSession(db, 'admin')) // master and admin share the panel cookie
  if (!s) return null
  const [u] = await db.query<any>(
    `select id, role, name, email, mobile from platform_users where id = $1 and status = 'active'`, [s.subject_id])
  if (!u) return null
  // The master panel never works on a store's own address (login there refuses the master too).
  if (u.role === 'master_admin' && (await storeHostOfRequest())) return null
  return { ...u, sessionHash: s.id_hash, stepUpAt: s.step_up_at }
})

export async function requireMaster(): Promise<PanelUser> {
  const u = await getPanelUser()
  if (!u) throw new ApiError(401, 'Please log in again')
  if (u.role !== 'master_admin') throw new ApiError(403, 'Only the master admin can do this')
  return u
}

export async function requireAdmin(): Promise<PanelUser> {
  const u = await getPanelUser()
  if (!u) throw new ApiError(401, 'Please log in again')
  if (u.role !== 'admin') throw new ApiError(403, 'Only store admins can do this')
  return u
}

/** The admin must own the store. Another store's slug gives 404, not 403 (no hint it exists). */
export async function requireStoreAdmin(slug: string): Promise<{ user: PanelUser; store: StoreRow }> {
  const user = await requireAdmin()
  const { getOwnedStore } = await import('../repos/stores')
  const store = await getOwnedStore(user.id, slug)
  if (!store) throw new ApiError(404, 'Store not found')
  return { user, store }
}

/** Risky actions need an OTP in the last 10 minutes (plans/04 §1 "Step-up"). */
export function requireStepUp(user: PanelUser) {
  if (!user.stepUpAt || Date.now() - new Date(user.stepUpAt).getTime() > 10 * 60 * 1000) {
    throw new ApiError(428, 'Please confirm with a one-time code first', 'step_up_required')
  }
}

// ── page versions (redirect instead of JSON errors) ──
export async function pageMaster(): Promise<PanelUser> {
  if (await storeHostOfRequest()) notFound()
  const u = await getPanelUser()
  if (!u) redirect('/login')
  if (u.role !== 'master_admin') redirect('/admin')
  return u
}

export async function pageAdmin(): Promise<PanelUser> {
  const u = await getPanelUser()
  if (!u) redirect(await panelLoginPath())
  if (u.role !== 'admin') redirect('/master')
  return u
}

export async function pageStoreAdmin(slug: string) {
  const user = await pageAdmin()
  const { getOwnedStore } = await import('../repos/stores')
  const store = await getOwnedStore(user.id, slug)
  if (!store) notFound()
  return { user, store }
}
