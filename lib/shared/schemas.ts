// Input rules used by both the forms and the APIs (plans/04-security.md §6).
import { z } from 'zod'
import { checkGstin, isStateCode } from './gstin'
import { checkStoreSlug, isEmail, normalizeMobile } from './text'
import { PREFIX_FORMAT } from './billNumber'

const text = (max: number, min = 1) => z.string().trim().min(min, 'Required').max(max, `At most ${max} characters`)
const optionalText = (max: number) => z.string().trim().max(max).transform((v) => (v ? v : undefined)).optional()

export const mobileField = z.string().transform((v, ctx) => {
  const m = normalizeMobile(v)
  if (!m) ctx.addIssue({ code: 'custom', message: 'Enter a valid 10-digit Indian mobile number' })
  return m ?? ''
})
export const emailField = z.string().trim().toLowerCase().refine(isEmail, 'Enter a valid email')
export const gstinField = z.string().trim().toUpperCase().transform((v, ctx) => {
  if (!v) return undefined
  const r = checkGstin(v)
  if (!r.ok) ctx.addIssue({ code: 'custom', message: r.error })
  return r.ok ? r.gstin : undefined
}).optional()
export const stateCodeField = z.string().refine(isStateCode, 'Pick a state')
export const pincodeField = z.string().trim().regex(/^[1-9]\d{5}$/, 'Pincode must be 6 digits')
export const paiseField = z.number().int('Use whole paise').min(0).max(1_000_000_000_00)

export const addressSchema = z.object({
  address1: text(120),
  address2: optionalText(120),
  city: text(60),
  stateCode: stateCodeField,
  pincode: pincodeField,
})
export type Address = z.infer<typeof addressSchema>

export const companySchema = addressSchema.extend({
  companyName: text(120, 2),
  gstin: gstinField,
  pan: z.string().trim().toUpperCase().regex(/^[A-Z]{5}\d{4}[A-Z]$/, 'PAN must look like ABCDE1234F').optional().or(z.literal('').transform(() => undefined)),
})

export const adminCreateSchema = companySchema.extend({
  name: text(80, 2),
  mobile: mobileField,
  email: emailField,
})

export const storeCreateSchema = z.object({
  adminId: z.uuid(),
  name: text(80, 2),
  slug: z.string().trim().toLowerCase().superRefine((v, ctx) => {
    const err = checkStoreSlug(v)
    if (err) ctx.addIssue({ code: 'custom', message: err })
  }),
  planId: z.uuid(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  payment: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('paid'), mode: z.enum(['cash', 'upi', 'bank', 'cheque', 'other']), reference: optionalText(60) }),
    z.object({ kind: z.literal('due'), dueOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
  ]),
  storageMode: z.enum(['supabase', 'r2']).default('supabase'),
  storageQuotaGb: z.number().min(1).max(1000).default(1),
  layout: z.enum(['classic', 'quick']).default('classic'),
})

export const planSchema = z.object({
  name: text(60, 2),
  code: z.string().trim().toLowerCase().regex(/^[a-z0-9-]{3,40}$/, 'Use 3–40 lowercase letters, numbers or dashes'),
  billingPeriod: z.enum(['monthly', 'quarterly', 'half_yearly', 'yearly', 'three_years']),
  pricePaise: paiseField,
  priceIncludesGst: z.boolean().default(false),
  maxProducts: z.number().int().min(1, 'Every plan needs a product limit').max(100000),
  isPublic: z.boolean().default(true),
  features: z.array(text(80)).max(10).default([]),
})

export const levelSchema = z.object({ name: text(30), kind: z.enum(['color', 'size', 'other']) })
export const nodeSchema = z.object({
  id: z.uuid(),
  parentId: z.uuid().nullable(),
  depth: z.number().int().min(1).max(3),
  value: text(40),
  colorHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/).nullable().optional(),
  pricePaise: paiseField.nullable(),
  sku: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{2,48}$/, 'SKU: letters, numbers and dashes').nullable().optional(),
  stock: z.number().int().min(-100000).max(10_000_000).nullable().optional(),
  isActive: z.boolean(),
  position: z.number().int().min(0),
})

export const categorySchema = z.object({ name: text(40, 1) })

export const productSchema = z.object({
  updatedAt: z.string().optional(),
  sku: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{2,32}$/, 'SKU: 2–32 letters, numbers or dashes'),
  title: text(120, 3),
  descriptionHtml: z.string().max(10000).default(''),
  gstRate: z.union([z.literal(0), z.literal(5), z.literal(12), z.literal(18), z.literal(28)]),
  hsn: z.string().trim().regex(/^\d{4,8}$/, 'HSN is 4–8 digits').optional().or(z.literal('').transform(() => undefined)),
  unit: text(12),
  minOrderQty: z.number().int().min(1).max(100000),
  basePricePaise: paiseField,
  mrpPaise: paiseField.nullable().optional(),
  lowStockAt: z.number().int().min(0).max(100000).default(5),
  status: z.enum(['draft', 'active']),
  levels: z.array(levelSchema).max(3),
  nodes: z.array(nodeSchema).max(400),
  /** Stock of a product with no options (colours/sizes). null = not tracked. */
  stock: z.number().int().min(0).max(10_000_000).nullable().optional(),
  /** Categories the product is in (a product can be in many). */
  categoryIds: z.array(z.uuid()).max(30).optional(),
  /**
   * New product copied from another: reuse that product's photos (same files, no upload).
   * Each source gallery (a colour id, or the source product id) maps to a colour id of the new
   * product, or 'product' for a product without options. Only used when creating.
   */
  copyPhotos: z.object({
    fromProductId: z.uuid(),
    galleries: z.array(z.object({ from: z.uuid(), to: z.union([z.uuid(), z.literal('product')]) })).max(100),
  }).optional(),
})
export type ProductInput = z.infer<typeof productSchema>

export const buyerSchema = z.object({
  companyName: text(120, 2),
  contactName: text(80, 2),
  gstin: gstinField,
  email: emailField.optional().or(z.literal('').transform(() => undefined)),
  billing: addressSchema,
  shipping: addressSchema.nullable(), // null = same as billing
})

const cartItem = z.object({ productId: z.uuid(), nodeId: z.uuid().nullable(), qty: z.number().int().min(1).max(100000) })

/** The buyer's cart becomes an open order (plans/16 §2). */
export const startOrderSchema = z.object({
  idempotencyKey: z.string().min(16).max(64),
  items: z.array(cartItem).min(1).max(100),
})

/** Add / change / remove one product in the buyer's open order (qty 0 removes it). */
export const openOrderItemSchema = z.object({
  productId: z.uuid(),
  nodeId: z.uuid().nullable(),
  qty: z.number().int().min(0).max(100000),
  mode: z.enum(['add', 'set']).default('set'),
})

/** The buyer confirms the open order with the version they saw. */
export const confirmOrderSchema = z.object({
  version: z.number().int().min(1),
  buyer: buyerSchema,
  notes: optionalText(500),
})

/** The seller's edit of an open order: quantity, rate and % discount per line, and an order discount. */
export const sellerQuoteSchema = z.object({
  version: z.number().int().min(1),
  lines: z.array(z.object({
    id: z.uuid().optional(), // missing = a product the seller is adding
    productId: z.uuid(),
    nodeId: z.uuid().nullable(),
    qty: z.number().int().min(1, 'Quantity must be at least 1').max(100000),
    unitPricePaise: paiseField,
    discountPct: z.number().min(0).max(100),
  })).min(1, 'Keep at least one product, or cancel the order').max(200),
  discount: z.object({ kind: z.enum(['none', 'pct', 'amount']), value: z.number().min(0).max(1_000_000_000_00) }),
  sellerNote: optionalText(500),
})

export const invoiceNoSchema = z.object({
  invoiceNo: z.string().trim().toUpperCase().min(1, 'Enter the invoice number').max(16, 'At most 16 characters (GST rule)')
    .regex(/^[A-Z0-9/-]+$/, 'Use letters, numbers, / and - only'),
})

export const STOCK_REASONS = {
  purchase: 'Stock received', damage: 'Damaged or lost', correction: 'Count correction', return: 'Returned by customer', adjust: 'Other',
} as const
export const stockAdjustSchema = z.object({
  productId: z.uuid(),
  nodeId: z.uuid().nullable(),
  mode: z.enum(['add', 'remove', 'set']),
  qty: z.number().int().min(0).max(10_000_000),
  reason: z.enum(['purchase', 'damage', 'correction', 'return', 'adjust']),
  note: optionalText(200),
})

export const paymentSchema = z.object({
  customerId: z.uuid(),
  amountPaise: z.number().int().min(1, 'Amount must be more than ₹0'),
  mode: z.enum(['cash', 'upi', 'bank', 'cheque', 'other']),
  reference: optionalText(60),
  receivedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  note: optionalText(300),
  allocations: z.array(z.object({ orderId: z.uuid(), amountPaise: z.number().int().min(1) })).optional(),
})

export const billSettingsSchema = z.object({
  title: z.enum(['Tax Invoice', 'Proforma Invoice', 'Estimate', 'Bill']).default('Tax Invoice'),
  prefix: z.string().trim().toUpperCase().regex(PREFIX_FORMAT, 'Prefix is 1–4 letters'),
  priceMode: z.enum(['exclusive', 'inclusive']).default('exclusive'),
  roundOff: z.boolean().default(true),
  accountName: optionalText(80),
  accountNo: z.string().trim().regex(/^\d{6,20}$/, 'Account number is 6–20 digits').optional().or(z.literal('').transform(() => undefined)),
  ifsc: z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'IFSC looks like HDFC0001234').optional().or(z.literal('').transform(() => undefined)),
  bankName: optionalText(80),
  upiId: z.string().trim().regex(/^[\w.-]{2,64}@[a-zA-Z]{2,64}$/, 'UPI ID looks like name@bank').optional().or(z.literal('').transform(() => undefined)),
  terms: optionalText(1000),
  paymentNote: optionalText(300),
  sendToCustomer: z.boolean().default(true),
  sendToAdmin: z.boolean().default(true),
})
export type BillSettings = z.infer<typeof billSettingsSchema>

export const profileSchema = z.object({
  displayName: optionalText(80),
  tagline: optionalText(120),
  about: optionalText(2000),
  bannerTitle: optionalText(80),
  bannerText: optionalText(200),
  // Home page hero (the big banner on top). Missing = shown, like before these settings existed.
  heroShow: z.boolean().default(true),
  heroPoints: z.boolean().default(true), // the 3 lines: GST bill / OTP login / fast dispatch
  heroText: z.boolean().default(true), // false + a photo = the photo alone, whole, no shade (banners with their own text)
  heroImageFocus: z.enum(['top', 'center', 'bottom']).default('center'), // which part of a tall photo stays in view
  contactWhatsapp: mobileField.optional().or(z.literal('').transform(() => undefined)),
  contactEmail: emailField.optional().or(z.literal('').transform(() => undefined)),
})
export type StoreProfile = Partial<z.infer<typeof profileSchema>> & { logoUrl?: string; logoObjectIds?: string[]; heroImageUrl?: string; heroImageSmallUrl?: string }

export const checkoutSettingsSchema = z.object({ allowBackorder: z.boolean().default(false) })

export const customerSchema = z.object({
  name: text(80, 2),
  companyName: optionalText(120),
  gstin: gstinField,
  mobile: mobileField.optional().or(z.literal('').transform(() => undefined)),
  email: emailField.optional().or(z.literal('').transform(() => undefined)),
  billing: addressSchema.nullable().optional(),
}).refine((c) => c.mobile || c.email, { message: 'Add a mobile number or an email', path: ['mobile'] })

export const managerSchema = z.object({ name: text(60, 2), mobile: mobileField })

export const ORDER_STATUSES = ['pending', 'placed', 'confirmed', 'packed', 'dispatched', 'delivered', 'cancelled', 'returned'] as const
export type OrderStatus = (typeof ORDER_STATUSES)[number]
/** What the seller can move an order to. pending → placed happens only when the buyer confirms. */
export const ORDER_FLOW: Record<OrderStatus, OrderStatus[]> = {
  pending: ['cancelled'],
  placed: ['confirmed', 'cancelled'],
  confirmed: ['packed', 'cancelled'],
  packed: ['dispatched', 'cancelled'],
  dispatched: ['delivered', 'returned'],
  delivered: ['returned'],
  cancelled: [],
  returned: [],
}
export const orderStatusSchema = z.object({ status: z.enum(ORDER_STATUSES), note: optionalText(300) })
