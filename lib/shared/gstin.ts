// GST state codes and GSTIN checks (format + mod-36 checksum).

export const STATES: ReadonlyArray<{ code: string; name: string }> = [
  { code: '01', name: 'Jammu and Kashmir' },
  { code: '02', name: 'Himachal Pradesh' },
  { code: '03', name: 'Punjab' },
  { code: '04', name: 'Chandigarh' },
  { code: '05', name: 'Uttarakhand' },
  { code: '06', name: 'Haryana' },
  { code: '07', name: 'Delhi' },
  { code: '08', name: 'Rajasthan' },
  { code: '09', name: 'Uttar Pradesh' },
  { code: '10', name: 'Bihar' },
  { code: '11', name: 'Sikkim' },
  { code: '12', name: 'Arunachal Pradesh' },
  { code: '13', name: 'Nagaland' },
  { code: '14', name: 'Manipur' },
  { code: '15', name: 'Mizoram' },
  { code: '16', name: 'Tripura' },
  { code: '17', name: 'Meghalaya' },
  { code: '18', name: 'Assam' },
  { code: '19', name: 'West Bengal' },
  { code: '20', name: 'Jharkhand' },
  { code: '21', name: 'Odisha' },
  { code: '22', name: 'Chhattisgarh' },
  { code: '23', name: 'Madhya Pradesh' },
  { code: '24', name: 'Gujarat' },
  { code: '26', name: 'Dadra and Nagar Haveli and Daman and Diu' },
  { code: '27', name: 'Maharashtra' },
  { code: '29', name: 'Karnataka' },
  { code: '30', name: 'Goa' },
  { code: '31', name: 'Lakshadweep' },
  { code: '32', name: 'Kerala' },
  { code: '33', name: 'Tamil Nadu' },
  { code: '34', name: 'Puducherry' },
  { code: '35', name: 'Andaman and Nicobar Islands' },
  { code: '36', name: 'Telangana' },
  { code: '37', name: 'Andhra Pradesh' },
  { code: '38', name: 'Ladakh' },
  { code: '97', name: 'Other Territory' },
]

const STATE_BY_CODE = new Map(STATES.map((s) => [s.code, s.name]))
export const stateName = (code: string | null | undefined) => (code ? STATE_BY_CODE.get(code) ?? null : null)
export const isStateCode = (code: string) => STATE_BY_CODE.has(code)

const CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'
export const GSTIN_FORMAT = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/

/** The 15th character of a GSTIN, from the first 14 (Luhn mod 36). */
export function gstinCheckChar(first14: string): string {
  let sum = 0
  for (let i = 0; i < 14; i++) {
    const value = CHARS.indexOf(first14[i])
    const product = value * (i % 2 === 0 ? 1 : 2)
    sum += Math.floor(product / 36) + (product % 36)
  }
  return CHARS[(36 - (sum % 36)) % 36]
}

export type GstinCheck = { ok: true; gstin: string; stateCode: string } | { ok: false; error: string }

export function checkGstin(raw: string): GstinCheck {
  const gstin = raw.trim().toUpperCase()
  if (!GSTIN_FORMAT.test(gstin)) return { ok: false, error: 'GSTIN must be 15 characters, like 24ABCDE1234F1Z5' }
  const stateCode = gstin.slice(0, 2)
  if (!isStateCode(stateCode)) return { ok: false, error: 'GSTIN starts with an unknown state code' }
  if (gstinCheckChar(gstin.slice(0, 14)) !== gstin[14]) return { ok: false, error: 'GSTIN check digit is wrong — please re-check the number' }
  return { ok: true, gstin, stateCode }
}
