// Shared between the browser and /propman/api/read-doc: reading one file for Files (a receipt, a bill, a lease…).
import { z } from 'zod'
import { REPORT_CATEGORIES } from './pmreport-schema'

export const DocPropertySchema = z.object({
  id: z.string().max(64),
  name: z.string().max(200),
  address: z.string().max(300),
  city: z.string().max(120),
})
export type DocProperty = z.infer<typeof DocPropertySchema>

export const ReadDocRequestSchema = z.object({
  fileName: z.string().max(300),
  mediaType: z.enum(['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'text/plain']),
  data: z.string().max(5_600_000).optional(),
  text: z.string().max(600_000).optional(),
  properties: z.array(DocPropertySchema).max(300),
  today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
})
export type ReadDocRequest = z.infer<typeof ReadDocRequestSchema>

const KINDS = ['receipt', 'bill', 'statement', 'tax_form', 'lease', 'insurance', 'closing', 'photo', 'other'] as const

export function docResultSchema(propertyIds: string[]) {
  return z.object({
    kind: z.enum(KINDS).describe('receipt: proof of a purchase or payment already made (store receipt, contractor paid invoice). bill: an amount due (utility, HOA, property tax bill, unpaid invoice). statement: bank, credit card, mortgage or property-manager statement. tax_form: 1098, 1099, W-9, property tax assessment. lease: a lease or addendum. insurance: policy, declarations page or renewal. closing: purchase/closing statement, deed, appraisal, inspection report. photo: a picture of a property or repair that is not a document. other: anything else'),
    vendor: z.string().describe('Store, company or person who issued it, short and clean (e.g. "Lowe\'s", "Evergy", "Ace Plumbing"). Empty if none'),
    date: z.string().describe('Purchase, invoice or statement date, YYYY-MM-DD, or empty'),
    total: z.number().nullable().describe('The total paid or due in dollars, including tax (e.g. 84.12), or null if there is none'),
    summary: z.string().describe('One short plain line saying what it is or what was bought, e.g. "Lumber, deck screws and exterior paint" or "Water and sewer for October". No prices'),
    items: z.array(z.string()).describe('Up to 8 main line items with prices as printed, e.g. "2x4x8 stud (12) $47.64". Empty for non-receipts'),
    direction: z.enum(['expense', 'income', 'none']).describe('expense: money the landlord spent or owes for a rental (receipts, bills, invoices). income: money received (a rent receipt, a deposit slip). none: nothing to record as a new transaction (leases, policies, tax forms, statements, closing papers, photos)'),
    categoryId: z.enum(['', ...REPORT_CATEGORIES]).describe('Best bookkeeping category when direction is expense or income, else empty'),
    confidence: z.enum(['high', 'medium', 'low']).describe('How sure you are of the category'),
    why: z.string().describe('For medium or low confidence: one short sentence on what you weighed (e.g. "Paint and trim could be a repair or part of a remodel"). Else empty'),
    propertyId: z.enum(['', ...propertyIds] as [string, ...string[]]).describe('The owner\'s property this belongs to, only when the document prints that property\'s address (service address, property address, lease premises). Empty when it does not (store receipts usually do not)'),
    addressSeen: z.string().describe('A property, service or premises address printed on it, as printed, or empty. Not the vendor\'s own store address'),
    notes: z.array(z.string()).describe('Short plain-English notes the owner should know, e.g. "Paid with a card ending 4821", "Past-due amount of $40 included", "Covers two properties". Usually empty'),
  })
}
export type DocResult = z.infer<ReturnType<typeof docResultSchema>>
