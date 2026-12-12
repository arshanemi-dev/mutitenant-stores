import { NextResponse, type NextRequest } from 'next/server'

// Host routing (plans/02-architecture.md "Hosts and routing"). No database here: the proxy only
// decides WHICH app part serves a host. The store layout looks the store up and every page/API
// checks access itself. Kept free of shared modules on purpose (Next docs: proxy runs before routes).
//
//   app.localhost:3030          → panels (/login, /master/*, /admin/*)
//   {slug}.localhost:3030       → that store's catalog (rewritten to /s/{host}/…),
//                                 plus its seller panel at /admin (login: /admin/login)
//   custom-domain.com           → same as a sub-domain store

const APP_HOST = (process.env.APP_HOST ?? 'app.localhost:3030').toLowerCase()
const PLATFORM = (process.env.PLATFORM_DOMAIN ?? 'localhost:3030').toLowerCase()
// Same rule as lib/server/env.ts: `next start` on localhost is plain http, like dev.
const isDev = process.env.NODE_ENV !== 'production' || /(^|\.)localhost(:\d+)?$|^127\.0\.0\.1(:\d+)?$/.test(APP_HOST)
// Photos of Cloudflare R2 stores may come straight from the bucket's public address.
// Photo uploads go from the browser straight to the R2 bucket.
const R2_UPLOAD = process.env.R2_ACCOUNT_ID ? `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com` : ''
// Stores connected to the seller's own Supabase: photos load from, and uploads go to, *.supabase.co.
const SELLER_SUPABASE = 'https://*.supabase.co'
const R2_ORIGIN = (() => { try { return process.env.R2_PUBLIC_URL ? new URL(process.env.R2_PUBLIC_URL).origin : '' } catch { return '' } })()

function csp(nonce: string) {
  return [
    `default-src 'self'`,
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? ` 'unsafe-eval'` : ''}`,
    `style-src 'self' 'unsafe-inline'`,
    `img-src 'self' blob: data: ${SELLER_SUPABASE}${R2_ORIGIN ? ` ${R2_ORIGIN}` : ''}`,
    `media-src 'self'${R2_ORIGIN ? ` ${R2_ORIGIN}` : ''}`,
    `font-src 'self'`,
    `connect-src 'self' ${SELLER_SUPABASE}${R2_UPLOAD ? ` ${R2_UPLOAD}` : ''}${isDev ? ' ws: wss:' : ''}`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
    `frame-ancestors 'none'`,
    ...(isDev ? [] : ['upgrade-insecure-requests']),
  ].join('; ')
}

export function proxy(req: NextRequest) {
  const host = (req.headers.get('host') ?? '').toLowerCase()
  const { pathname, search } = req.nextUrl
  const nonce = btoa(crypto.randomUUID())
  const policy = csp(nonce)
  const headers = new Headers(req.headers)
  headers.set('x-nonce', nonce)
  headers.set('Content-Security-Policy', policy)
  const done = (res: NextResponse) => {
    res.headers.set('Content-Security-Policy', policy)
    return res
  }
  const notFound = () => new NextResponse('Not found', { status: 404, headers: { 'Content-Type': 'text/plain' } })

  // Panels. The deployment's own *.vercel.app address also opens the panels, so the app can be
  // used (and the first login done) before the real domain is pointed at Vercel.
  if (host === APP_HOST || (!isDev && host.endsWith('.vercel.app'))) {
    if (pathname === '/s' || pathname.startsWith('/s/')) return notFound()
    return done(NextResponse.next({ request: { headers } }))
  }
  // The bare platform domain has no catalog: send people to the panel login.
  if (host === PLATFORM || host === `www.${PLATFORM}`) {
    const url = new URL(req.url)
    url.host = APP_HOST
    return NextResponse.redirect(url)
  }
  // Vercel runs the hourly job on the deployment's own *.vercel.app address, not APP_HOST. The route
  // itself refuses any call without CRON_SECRET.
  if (pathname.startsWith('/api/cron/') || pathname === '/api/health') return done(NextResponse.next({ request: { headers } }))
  // A store host
  if (pathname.startsWith('/_next/') || pathname.startsWith('/media/') || pathname.startsWith('/api/store/') || pathname === '/favicon.ico') {
    return done(NextResponse.next({ request: { headers } }))
  }
  // The seller panel also opens on the store's own address: {slug}.domain/admin. Its login is
  // /admin/login (/login there is the customers' login). The pages themselves only let the owner in;
  // the master panel and its APIs stay on the panel host only.
  if (pathname === '/admin/login') {
    const url = req.nextUrl.clone()
    url.pathname = '/login'
    return done(NextResponse.rewrite(url, { request: { headers } }))
  }
  if (pathname === '/admin' || pathname.startsWith('/admin/') || pathname.startsWith('/api/admin/') ||
      pathname === '/api/auth/login' || pathname === '/api/auth/login/verify' || pathname === '/api/auth/logout' ||
      (isDev && pathname === '/dev/outbox')) {
    return done(NextResponse.next({ request: { headers } }))
  }
  if (pathname.startsWith('/api/') || pathname.startsWith('/s/') || pathname.startsWith('/master') || pathname.startsWith('/admin')) return notFound()
  const url = req.nextUrl.clone()
  url.pathname = `/s/${encodeURIComponent(host)}${pathname === '/' ? '' : pathname}`
  url.search = search
  return done(NextResponse.rewrite(url, { request: { headers } }))
}

export const config = {
  matcher: ['/((?!_next/static|_next/image).*)'],
}
