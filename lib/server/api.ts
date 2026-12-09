import 'server-only'
import { NextResponse, type NextRequest } from 'next/server'
import { z, ZodError, type ZodType } from 'zod'

// Every API route goes through `route()`: it checks the Origin on writes (CSRF), turns known
// errors into clean JSON, and never leaks stack traces.

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string, public fields?: Record<string, string>) {
    super(message)
  }
}

export const fail = (status: number, message: string, code?: string, fields?: Record<string, string>): never => {
  throw new ApiError(status, message, code, fields)
}

type Handler<C> = (req: NextRequest, ctx: C) => Promise<Response | unknown>

export function route<C = { params: Promise<Record<string, string>> }>(fn: Handler<C>) {
  return async (req: NextRequest, ctx: C): Promise<Response> => {
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') checkOrigin(req)
      const out = await fn(req, ctx)
      if (out instanceof Response) return out
      return NextResponse.json(out ?? { ok: true })
    } catch (e) {
      return errorResponse(e)
    }
  }
}

export function errorResponse(e: unknown): Response {
  if (e instanceof ApiError) {
    const headers: Record<string, string> = {}
    if (e.status === 429 && e.code) headers['Retry-After'] = e.code.replace(/\D/g, '') || '60'
    return NextResponse.json({ error: e.message, code: e.code, fields: e.fields }, { status: e.status, headers })
  }
  if (e instanceof ZodError) {
    const fields: Record<string, string> = {}
    for (const i of e.issues) fields[i.path.join('.') || '_'] ??= i.message
    return NextResponse.json({ error: 'Please check the highlighted fields', fields }, { status: 400 })
  }
  console.error('[api] unexpected error', e)
  return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 })
}

/** CSRF: a write must come from the same host it is sent to. */
function checkOrigin(req: NextRequest) {
  const origin = req.headers.get('origin')
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host')
  if (!origin) {
    // Browsers always send Origin on cross-site POSTs; server-to-server calls (cron) use a secret instead.
    if (req.headers.get('authorization')?.startsWith('Bearer ')) return
    throw new ApiError(403, 'Missing origin')
  }
  try {
    if (new URL(origin).host !== host) throw new ApiError(403, 'Request blocked (wrong origin)')
  } catch (e) {
    if (e instanceof ApiError) throw e
    throw new ApiError(403, 'Request blocked (bad origin)')
  }
}

export async function body<T extends ZodType>(req: NextRequest, schema: T): Promise<z.infer<T>> {
  let data: unknown
  try {
    data = await req.json()
  } catch {
    throw new ApiError(400, 'Request body must be JSON')
  }
  return schema.parse(data)
}

export function clientIp(req: Request): string {
  return req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('x-real-ip') || '127.0.0.1'
}
