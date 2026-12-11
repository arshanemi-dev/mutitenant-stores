import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanDomain } from '@/lib/server/domains'
import { env } from '@/lib/server/env'
import { fileFromUrl, imageKey, logoKey, providerForStore, rawKey, SUPABASE_KEY } from '@/lib/server/storage/providers'
import { cleanProjectUrl, sellerPublicUrl, sellerSignUpload, testOwnSupabase } from '@/lib/server/storage/sellerSupabase'

const store = { id: '11111111-1111-4111-8111-111111111111', admin_id: '22222222-2222-4222-8222-222222222222' }
const img = '33333333-3333-4333-8333-333333333333'

describe('seller’s own domain', () => {
  it('cleans what people paste', () => {
    expect(cleanDomain('https://Shop.SellerBrand.com/products?x=1')).toEqual({ host: 'shop.sellerbrand.com' })
    expect(cleanDomain('sellerbrand.co.in.')).toEqual({ host: 'sellerbrand.co.in' })
  })
  it('refuses platform, Vercel and broken domains', () => {
    const platform = env.PLATFORM_DOMAIN.replace(/:\d+$/, '')
    expect('error' in cleanDomain(`abc.${platform}`)).toBe(true)
    expect('error' in cleanDomain('myshop.vercel.app')).toBe(true)
    expect('error' in cleanDomain('not a domain')).toBe(true)
    expect('error' in cleanDomain('-bad-.com')).toBe(true)
  })
})

describe('seller’s own Supabase storage', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('accepts only Supabase project URLs (no requests to other servers)', () => {
    expect(cleanProjectUrl('https://abcd.supabase.co/')).toBe('https://abcd.supabase.co')
    expect(cleanProjectUrl('https://abcd.supabase.co/rest/v1')).toBe('https://abcd.supabase.co')
    expect(cleanProjectUrl('http://abcd.supabase.co')).toBeNull()
    expect(cleanProjectUrl('https://evil.example.com')).toBeNull()
    expect(cleanProjectUrl('https://abcd.supabase.co.evil.com')).toBeNull()
  })

  it('keeps files under the store id and reads saved URLs back', () => {
    expect(providerForStore({ storage_mode: 'own_supabase' })).toBe('supabase')
    const key = imageKey('supabase', store, img, 1000)
    expect(key).toBe(`${store.id}/images/${img}-1000.webp`)
    expect(SUPABASE_KEY.test(logoKey('supabase', store, img))).toBe(true)
    expect(rawKey('supabase', store.id, img)).toBe(`${store.id}/raw/${img}`)
    const url = sellerPublicUrl({ url: 'https://abcd.supabase.co', secretKey: 'x' }, key)
    expect(url).toBe(`https://abcd.supabase.co/storage/v1/object/public/store-media/${key}`)
    expect(fileFromUrl(url)).toEqual({ provider: 'supabase', key })
    expect(fileFromUrl(`https://abcd.supabase.co/storage/v1/object/public/store-media/${store.id}/raw/${img}`)).toBeNull()
  })

  it('creates the public bucket when missing, and tests a file', async () => {
    const calls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      calls.push(`${init.method} ${String(url).replace('https://abcd.supabase.co/storage/v1', '')}`)
      expect((init.headers as Record<string, string>).apikey).toBe('sb_secret_test')
      if (init.method === 'GET') return new Response(JSON.stringify({ message: 'Bucket not found' }), { status: 404 })
      return new Response('{}', { status: 200 })
    }))
    const r = await testOwnSupabase({ url: 'https://abcd.supabase.co', secretKey: 'sb_secret_test' })
    expect(r).toEqual({ bucket: 'created', database: 'not_given' })
    expect(calls[0]).toBe('GET /bucket/store-media')
    expect(calls[1]).toBe('POST /bucket')
    expect(calls.some((c) => c.startsWith('POST /object/store-media/_platform-check/'))).toBe(true)
    expect(calls.at(-1)).toBe('DELETE /object/store-media')
  })

  it('says clearly when the key is wrong', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 403 })))
    await expect(testOwnSupabase({ url: 'https://abcd.supabase.co', secretKey: 'anon' })).rejects.toThrow(/service_role/)
  })

  it('gives the browser a one-file signed upload link', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ url: '/object/upload/sign/store-media/a/raw/b?token=t' }), { status: 200 })))
    expect(await sellerSignUpload({ url: 'https://abcd.supabase.co', secretKey: 'k' }, 'a/raw/b')).toBe('https://abcd.supabase.co/storage/v1/object/upload/sign/store-media/a/raw/b?token=t')
  })
})
