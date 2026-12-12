import 'server-only'
import { headers } from 'next/headers'
import { env } from '../env'

// The seller panel opens on the panel host (app.blousekart.com/admin) AND on the store's own
// address (blousekart.blousekart.com/admin, or the seller's custom domain). On a store's address
// only that store's admin can log in; the master panel stays on the panel host only.

/** This request's host when it is a store's own address, else null (the panel host). */
export async function storeHostOfRequest(): Promise<string | null> {
  const host = ((await headers()).get('host') ?? '').toLowerCase()
  // Same rule as proxy.ts: the deployment's *.vercel.app address also opens the panels.
  if (!host || host === env.APP_HOST.toLowerCase() || host.endsWith('.vercel.app')) return null
  return host
}

/** Where the panel login lives on this host: /login on the panel host, /admin/login on a store's address. */
export async function panelLoginPath(): Promise<string> {
  return (await storeHostOfRequest()) ? '/admin/login' : '/login'
}
