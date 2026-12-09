import { describe, expect, it } from 'vitest'
import { fileFromUrl, imageKey, logoKey, LOCAL_KEY, mediaUrl, providerForStore, R2_KEY } from '@/lib/server/storage/providers'

const store = { id: '11111111-1111-4111-8111-111111111111', admin_id: '22222222-2222-4222-8222-222222222222' }
const img = '33333333-3333-4333-8333-333333333333'

describe('storage folders', () => {
  it('puts Cloudflare files under the store owner’s user id', () => {
    expect(imageKey('r2', store, img, 1000)).toBe(`${store.admin_id}/${store.id}/images/${img}-1000.webp`)
    expect(logoKey('r2', store, img)).toBe(`${store.admin_id}/${store.id}/logo/${img}-512.webp`)
    expect(R2_KEY.test(imageKey('r2', store, img, 400))).toBe(true)
    expect(LOCAL_KEY.test(imageKey('local', store, img, 400))).toBe(true)
  })
  it('turns a saved URL back into the right file, and refuses anything else', () => {
    const key = imageKey('r2', store, img, 2000)
    expect(fileFromUrl(mediaUrl('r2', key))).toEqual({ provider: 'r2', key })
    expect(fileFromUrl(mediaUrl('local', imageKey('local', store, img, 400)))).toEqual({ provider: 'local', key: imageKey('local', store, img, 400) })
    expect(fileFromUrl('/media/r2/../../etc/passwd')).toBeNull()
    expect(fileFromUrl('https://evil.example/x.webp')).toBeNull()
  })
  it('uses own storage unless the master picked Cloudflare', () => {
    expect(providerForStore({ storage_mode: 'supabase' })).toBe('local')
  })
})
