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
})

export const planSchema = z.object({
  name: text(60, 2),
  code: z.string().trim().toLowerCase().regex(/^[a-z0-9-]{3,40}$/, 'Use 3–40 lowercase letters, numbers or dashes'),
  billingPeriod: z.enum(['monthly', 'quarterly', 'yearly']),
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

export const checkoutSchema = z.object({
  idempotencyKey: z.string().min(16).max(64),
  items: z.array(z.object({ productId: z.uuid(), nodeId: z.uuid().nullable(), qty: z.number().int().min(1).max(100000) })).min(1).max(100),
  buyer: buyerSchema,
  notes: optionalText(500),
  expectedTotalPaise: z.number().int().optional(),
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
  contactWhatsapp: mobileField.optional().or(z.literal('').transform(() => undefined)),
  contactEmail: emailField.optional().or(z.literal('').transform(() => undefined)),
})
export type StoreProfile = z.infer<typeof profileSchema> & { logoUrl?: string; logoObjectIds?: string[] }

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

export const ORDER_STATUSES = ['placed', 'confirmed', 'packed', 'dispatched', 'delivered', 'cancelled', 'returned'] as const
export type OrderStatus = (typeof ORDER_STATUSES)[number]
export const ORDER_FLOW: Record<OrderStatus, OrderStatus[]> = {
  placed: ['confirmed', 'cancelled'],
  confirmed: ['packed', 'cancelled'],
  packed: ['dispatched', 'cancelled'],
  dispatched: ['delivered', 'returned'],
  delivered: ['returned'],
  cancelled: [],
  returned: [],
}
export const orderStatusSchema = z.object({ status: z.enum(ORDER_STATUSES), note: optionalText(300) })
