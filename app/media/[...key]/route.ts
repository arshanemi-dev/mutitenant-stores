import { getFile, LOCAL_KEY, R2_KEY, type StoredFile } from '@/lib/server/storage/providers'

// Public product photos and logos (the catalog is public). Raw uploads are never served.
//   /media/{key}      → own storage (local disk)
//   /media/r2/{key}   → Cloudflare R2, when the bucket has no public URL (R2_PUBLIC_URL)
export async function GET(_req: Request, { params }: { params: Promise<{ key: string[] }> }) {
  const { key } = await params
  const path = key.join('/')
  let file: StoredFile | null = null
  if (path.startsWith('r2/') && R2_KEY.test(path.slice(3))) file = { provider: 'r2', key: path.slice(3) }
  else if (LOCAL_KEY.test(path)) file = { provider: 'local', key: path }
  if (!file) return new Response('Not found', { status: 404 })
  try {
    const body = await getFile(file)
    return new Response(new Uint8Array(body), { headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' } })
  } catch {
    return new Response('Not found', { status: 404 })
  }
}
