import { describe, expect, it } from 'vitest'
import { privacyOf, termsOf, type LegalCtx } from '@/lib/shared/legal'

const ctx: LegalCtx = { company: 'Shree Textiles', store: 'Shree', city: 'Surat', state: 'Gujarat', gstin: '24ABCDE1234F1Z5', email: 'sales@shree.test', phone: '+919811122233', platform: 'StoreDesk' }
const text = (s: ReturnType<typeof termsOf>) => JSON.stringify(s)

describe('common terms and privacy', () => {
  it('fill in each seller’s own details', () => {
    const t = text(termsOf(ctx))
    expect(t).toContain('Shree Textiles')
    expect(t).toContain('GSTIN 24ABCDE1234F1Z5')
    expect(t).toContain('courts at Surat, Gujarat')
    expect(t).toContain('sales@shree.test')
    expect(text(privacyOf(ctx))).toContain('Digital Personal Data Protection Act, 2023')
  })

  it('add the seller’s bill terms as their own section, only when set', () => {
    expect(termsOf(ctx).some((s) => s.title === 'Our bill terms')).toBe(false)
    const own = termsOf({ ...ctx, billTerms: 'Goods once sold will not be taken back.\nInterest @18% after 30 days.' }).find((s) => s.title === 'Our bill terms')
    expect(own?.body).toEqual(['Goods once sold will not be taken back.', 'Interest @18% after 30 days.'])
  })

  it('never print empty contact or GSTIN', () => {
    const t = text(termsOf({ ...ctx, gstin: null, email: null, phone: null }))
    expect(t).not.toContain('GSTIN null')
    expect(t).toContain('the contact details on our Company page')
  })
})
