// Per-store storefront theme: checked JSON → CSS variables (plans/13-ui-ux-design.md §4).
// Only safe values are allowed: #RRGGBB colors, a font from FONT_LIST, numbers in range.

import { z } from 'zod'

export const FONT_LIST = [
  { key: 'inter', label: 'Inter' },
  { key: 'poppins', label: 'Poppins' },
  { key: 'jakarta', label: 'Plus Jakarta Sans' },
  { key: 'dmsans', label: 'DM Sans' },
  { key: 'nunito', label: 'Nunito' },
  { key: 'outfit', label: 'Outfit' },
  { key: 'manrope', label: 'Manrope' },
  { key: 'roboto', label: 'Roboto' },
  { key: 'opensans', label: 'Open Sans' },
  { key: 'notosans', label: 'Noto Sans' },
] as const
export type FontKey = (typeof FONT_LIST)[number]['key']
const FONT_KEYS = FONT_LIST.map((f) => f.key) as [FontKey, ...FontKey[]]

export const FONT_SCALE_STEPS = [0.875, 0.9375, 1, 1.0625, 1.125, 1.1875, 1.25] as const
export const RADIUS_PRESETS = { sharp: ['2px', '4px'], soft: ['8px', '14px'], round: ['14px', '24px'] } as const

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a color like #1F6FEB')

export const themeSchema = z.object({
  preset: z.string().max(20).default('clean'),
  mode: z.enum(['light', 'dark']).default('light'),
  primary: hex.default('#4F46E5'),
  accent: hex.default('#F59E0B'),
  font: z.enum(FONT_KEYS).default('inter'),
  fontScale: z.number().min(0.875).max(1.25).default(1),
  radius: z.enum(['sharp', 'soft', 'round']).default('soft'),
  /** Theme 1 "classic" = catalog grid + product pages. Theme 2 "quick" = one page, add to cart from the list. */
  layout: z.enum(['classic', 'quick']).default('classic'),
})
export type StoreTheme = z.infer<typeof themeSchema>

export const DEFAULT_THEME: StoreTheme = themeSchema.parse({})

export const LAYOUTS = [
  { key: 'classic', name: 'Theme 1 · Classic', text: 'Catalog grid, a page for each product, Buy now.' },
  { key: 'quick', name: 'Theme 2 · Quick order', text: 'One page: photos, colours, sizes and prices on every product. Add to cart turns into − 1 +.' },
] as const

export const THEME_PRESETS: Array<{ key: string; label: string; theme: Partial<StoreTheme> }> = [
  { key: 'clean', label: 'Clean', theme: { mode: 'light', primary: '#4F46E5', accent: '#F59E0B', font: 'inter', radius: 'soft' } },
  { key: 'bold', label: 'Bold', theme: { mode: 'light', primary: '#E11D48', accent: '#0EA5E9', font: 'poppins', radius: 'round' } },
  { key: 'elegant', label: 'Elegant', theme: { mode: 'light', primary: '#6D28D9', accent: '#B45309', font: 'jakarta', radius: 'soft' } },
  { key: 'fresh', label: 'Fresh', theme: { mode: 'light', primary: '#059669', accent: '#F59E0B', font: 'nunito', radius: 'round' } },
  { key: 'ocean', label: 'Ocean', theme: { mode: 'light', primary: '#0369A1', accent: '#06B6D4', font: 'dmsans', radius: 'soft' } },
  { key: 'wholesale', label: 'Wholesale', theme: { mode: 'light', primary: '#111827', accent: '#F97316', font: 'manrope', radius: 'sharp' } },
  { key: 'midnight', label: 'Midnight', theme: { mode: 'dark', primary: '#A78BFA', accent: '#F472B6', font: 'outfit', radius: 'soft' } },
]

/** Parse untrusted JSON into a valid theme; unknown/bad values fall back to defaults. */
export function normalizeTheme(raw: unknown): StoreTheme {
  const r = themeSchema.safeParse(raw ?? {})
  if (r.success) return { ...r.data, fontScale: snapScale(r.data.fontScale) }
  return DEFAULT_THEME
}

export function snapScale(v: number): number {
  return FONT_SCALE_STEPS.reduce((best, s) => (Math.abs(s - v) < Math.abs(best - v) ? s : best), 1 as number)
}

// ── colour maths (WCAG), same idea as the reference lib/themeContrast.js ──
const channels = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
function luminance(h: string) {
  const [r, g, b] = channels(h).map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export function contrastRatio(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}
function mix(from: string, to: string, t: number) {
  const a = channels(from)
  const b = channels(to)
  return `#${a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, '0')).join('')}`
}
/** Black or white text, whichever reads better on `bg`. */
export const readableOn = (bg: string) => (contrastRatio(bg, '#FFFFFF') >= contrastRatio(bg, '#111111') ? '#FFFFFF' : '#111111')
/** Move a colour toward `toward` until it reaches `min` contrast on `bg`. */
export function ensureContrast(color: string, bg: string, toward: string, min = 4.5) {
  let c = color
  for (let step = 1; step <= 20 && contrastRatio(c, bg) < min; step++) c = mix(color, toward, step * 0.05)
  return c
}
const rgb = (h: string) => channels(h).join(' ')

const SURFACES = {
  light: { bg: '#FFFFFF', surface: '#F6F7F9', card: '#FFFFFF', border: '#E5E7EB', text: '#0F172A', muted: '#64748B' },
  dark: { bg: '#0B0C10', surface: '#111318', card: '#161920', border: '#262A33', text: '#F1F5F9', muted: '#94A3B8' },
}

/** CSS variables for the storefront <html style>. */
export function themeCssVars(t: StoreTheme): Record<string, string> {
  const s = SURFACES[t.mode]
  // A primary that disappears on the page background is nudged toward the text colour.
  const primary = ensureContrast(t.primary, s.bg, s.text, 3)
  const muted = ensureContrast(s.muted, s.surface, s.text, 4.5)
  const [rSm, rLg] = RADIUS_PRESETS[t.radius]
  return {
    '--st-primary': primary,
    '--st-primary-rgb': rgb(primary),
    '--st-on-primary': readableOn(primary),
    '--st-accent': t.accent,
    '--st-on-accent': readableOn(t.accent),
    '--st-bg': s.bg,
    '--st-surface': s.surface,
    '--st-card': s.card,
    '--st-border': s.border,
    '--st-text': s.text,
    '--st-muted': muted,
    '--st-radius-sm': rSm,
    '--st-radius-lg': rLg,
    '--st-font-scale': String(t.fontScale),
    '--st-font': `var(--font-${t.font})`,
  }
}
