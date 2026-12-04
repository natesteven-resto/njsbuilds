// Shared between the browser and the /propman/api/read-report route: what we send, and what comes back.
import { z } from 'zod'

/** A property as the reader sees it, so it can match the report's addresses to your properties. */
export const ReportPropertySchema = z.object({
  id: z.string().max(64),
  name: z.string().max(200),
  address: z.string().max(300),
  city: z.string().max(120),
  state: z.string().max(40),
  units: z.array(z.object({ id: z.string().max(64), name: z.string().max(120) })).max(500),
})
export type ReportProperty = z.infer<typeof ReportPropertySchema>

export const ReadReportRequestSchema = z.object({
  fileName: z.string().max(300),
  /** application/pdf, image/jpeg, image/png, image/webp, image/gif, or text/plain for everything we turned into text. */
  mediaType: z.enum(['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'text/plain']),
  /** Base64 for PDFs and images. */
  data: z.string().max(5_600_000).optional(),
  /** Text for spreadsheets, CSV, email and text files. */
  text: z.string().max(600_000).optional(),
  properties: z.array(ReportPropertySchema).min(1).max(300),
  today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
})
export type ReadReportRequest = z.infer<typeof ReadReportRequestSchema>

/** The categories the reader may use. Ids match _lib/categories.ts. */
export const REPORT_CATEGORIES = [
  'rent', 'late_fees', 'pet_fees', 'app_fees', 'other_income', 'security_deposit', 'owner_contribution',
  'advertising', 'auto_travel', 'cleaning_maintenance', 'commissions', 'insurance', 'legal_professional', 'management_fees',
  'mortgage_interest', 'other_interest', 'repairs', 'supplies', 'taxes', 'utilities', 'hoa', 'software_fees', 'licenses', 'other_expense',
  'capital_improvement', 'mortgage_principal', 'deposit_return', 'owner_distribution', 'manager_reserve',
] as const

/** The reader's answer. Property and unit ids are checked against what we sent before anything is shown. */
export function reportResultSchema(propertyIds: string[], unitIds: string[]) {
  const pid = z.enum(['', ...propertyIds] as [string, ...string[]])
  const uid = z.enum(['', ...unitIds] as [string, ...string[]])
  return z.object({
    manager: z.string().describe('The property management company, as named on the report'),
    periodStart: z.string().describe('First day the report covers, YYYY-MM-DD, or empty'),
    periodEnd: z.string().describe('Last day the report covers, YYYY-MM-DD, or empty'),
    reportTotals: z.object({
      income: z.number().nullable().describe('Total income/receipts for the period as printed on the report, in dollars, or null'),
      expenses: z.number().nullable().describe('Total expenses/disbursements for the period as printed (not counting the owner payout), in dollars, or null'),
      ownerPayout: z.number().nullable().describe('What was paid out to the owner for the period, in dollars, or null'),
    }),
    properties: z.array(z.object({
      label: z.string().describe('The property as written on the report; lines refer to it by this exact label'),
      propertyId: pid.describe('The matching property id from the list, or empty if none matches'),
      address: z.string().describe('Street address from the report, e.g. 77 Elm Ct'),
      city: z.string().describe('City from the report, or empty'),
      state: z.string().describe('Two-letter state code from the report, or empty'),
      zip: z.string().describe('ZIP code from the report, or empty'),
      units: z.array(z.string()).describe('Unit names the report uses for this property (e.g. "Unit 1", "#2B"); empty for a single house'),
    })).describe('Every property the report covers, matched or not'),
    lines: z.array(z.object({
      date: z.string().describe('YYYY-MM-DD'),
      propertyLabel: z.string().describe('The label of this line\'s property, exactly as in properties[].label; empty for a line not tied to a property'),
      propertyId: pid,
      unitLabel: z.string().describe('The unit as the report names it, or empty'),
      unitId: uid,
      kind: z.enum(['income', 'expense']),
      categoryId: z.enum(REPORT_CATEGORIES),
      amount: z.number().describe('Dollars, always positive'),
      description: z.string().describe('The line as written on the report, cleaned up'),
      payee: z.string().describe('Vendor paid, tenant who paid, or the manager for its fees'),
      confidence: z.enum(['high', 'medium', 'low']),
      why: z.string().describe('One short plain-English sentence on the category choice, for anything not obvious; else empty'),
    })),
    notes: z.array(z.string()).describe('Anything the owner should know, in plain English: balances held, unclear lines, items needing a decision'),
  })
}
export type ReportResult = z.infer<ReturnType<typeof reportResultSchema>>
export type ReportLine = ReportResult['lines'][number]
