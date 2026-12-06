// Shared between the browser and /propman/api/read-loan: reading a mortgage statement or a Form 1098.
import { z } from 'zod'

export const ReadLoanRequestSchema = z.object({
  fileName: z.string().max(300),
  mediaType: z.enum(['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'text/plain']),
  data: z.string().max(5_600_000).optional(),
  text: z.string().max(600_000).optional(),
  today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
})
export type ReadLoanRequest = z.infer<typeof ReadLoanRequestSchema>

const money = (what: string) => z.number().nullable().describe(what + ', in dollars (e.g. 1234.56), or null if the document does not show it')

export const LoanResultSchema = z.object({
  docType: z.enum(['statement', 'form1098', 'other']).describe('statement: a monthly mortgage statement or payoff/loan summary. form1098: IRS Form 1098 Mortgage Interest Statement (or the lender\'s year-end tax statement). other: neither'),
  lender: z.string().describe('The lender or loan servicer, as named on the document'),
  propertyAddress: z.string().describe('The property address the loan is for, or empty'),
  statementDate: z.string().describe('Statement date (statement) or the last day of the tax year (form1098), YYYY-MM-DD, or empty'),
  principalBalance: money('Unpaid / outstanding principal balance as of the statement date (not the payoff amount, not including escrow)'),
  interestRate: z.number().nullable().describe('Interest rate as a percent, e.g. 6.25, or null'),
  monthlyPayment: money('The full regular monthly payment due, including escrow'),
  escrowTaxes: money('Monthly escrow for property taxes'),
  escrowInsurance: money('Monthly escrow for homeowners/hazard insurance (include mortgage insurance/PMI here only if shown together with it)'),
  escrowTotal: money('Total monthly escrow when the document does not split taxes and insurance'),
  dueDay: z.number().nullable().describe('Day of the month the payment is due (1-31), or null'),
  taxYear: z.number().nullable().describe('form1098: the tax year the form covers, e.g. 2026; else null'),
  interestPaid: money('form1098: Box 1, mortgage interest received from payer/borrower for the year'),
  startPrincipal: money('form1098: Box 2, outstanding mortgage principal (as of January 1 or origination)'),
  notes: z.array(z.string()).describe('Short plain-English notes for the owner: anything unusual or missing (for example escrow not split into taxes and insurance, an adjustable rate, a late fee or past-due amount)'),
})
export type LoanResult = z.infer<typeof LoanResultSchema>
