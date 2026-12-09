import { getObject } from '@/lib/server/storage'

// Public product photos and logos (the catalog is public). Raw uploads are never served.
export async function GET(_req: Request, { params }: { params: Promise<{ key: string[] }> }) {
  const { key } = await params
  const path = key.join('/')
  if (!/^(p|l)\/[0-9a-f-]{36}\/[0-9a-f-]{36}-\d{3,4}\.webp$/.test(path)) return new Response('Not found', { status: 404 })
  try {
    const body = await getObject(path)
    return new Response(new Uint8Array(body), { headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' } })
  } catch {
    return new Response('Not found', { status: 404 })
  }
}
