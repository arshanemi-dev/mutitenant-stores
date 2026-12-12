import type { NextConfig } from 'next'

// Security headers that don't change per request. The CSP (with a fresh nonce) is set in proxy.ts.
const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
]
// HTTPS-only header, except for a local build (app.localhost), which is plain http.
const appHost = (process.env.APP_HOST ?? 'app.localhost:3030').toLowerCase()
if (!/(^|\.)localhost(:\d+)?$|^127\.0\.0\.1(:\d+)?$/.test(appHost)) {
  securityHeaders.push({ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' })
}

const nextConfig: NextConfig = {
  poweredByHeader: false,
  turbopack: { root: process.cwd() },
  serverExternalPackages: ['@electric-sql/pglite', 'jspdf', 'jspdf-autotable', 'sharp', 'postgres'],
  outputFileTracingIncludes: { '/**': ['./db/**/*.sql', './assets/fonts/**'] },
  // The proxy buffers request bodies; photo uploads (PUT, up to 30 MB) must fit.
  experimental: { proxyClientMaxBodySize: '31mb' },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }]
  },
}

export default nextConfig
