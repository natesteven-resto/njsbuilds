/**
 * Reads a property manager's owner statement (PDF, photo, spreadsheet or text) with Claude and returns
 * every line as a coded transaction for the owner to review. Nothing is saved here: the browser shows
 * the lines, the owner fixes what's off, and only then are they added to the books.
 *
 * Signed-in landlords only (it spends API credits): the Supabase session cookie must belong to a user
 * who owns books.
 */
import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import { createServerClient } from '@supabase/ssr'
import { NextRequest, NextResponse } from 'next/server'
import { getPropManConfig } from '@/lib/propman-config'
import { ReadReportRequestSchema, reportResultSchema } from '../../_lib/pmreport-schema'

export const maxDuration = 300

const SYSTEM = `You read monthly owner statements from property management companies and turn them into bookkeeping entries for a small landlord who files IRS Schedule E. The landlord is not an accountant; your coding has to be right so their taxes are right.

Record every money movement in the period's activity, one entry per line on the statement, each as a positive dollar amount with kind income or expense. Skip what isn't a transaction: beginning and ending balances, subtotals and totals, year-to-date columns, prior-period carry-forwards, and the cash balance the manager holds.

How to code each line (categoryId):
- Rent collected from tenants: rent. Record the full rent the manager collected, not the amount after their fees; the fees are separate expense lines. Prepaid rent is still rent.
- Late fees: late_fees. Pet rent or pet fees: pet_fees. Application fees: app_fees. Utility reimbursements, laundry, parking, storage, other tenant charges: other_income.
- Security deposit collected: security_deposit (it is held money, not income). Deposit refunded to a tenant: deposit_return. A deposit kept to cover damage or unpaid rent becomes income: code it other_income (or rent if it covered unpaid rent) and say so in why.
- The manager's monthly fee (percent of rent or flat), plus their admin, inspection, renewal-processing and eviction-processing fees: management_fees.
- Leasing, tenant placement or new-lease commission fees: commissions.
- Repairs and maintenance labor or parts that fix what broke (plumbing, electrical, appliance repair, painting a patch, lock change): repairs.
- Landscaping, lawn, snow removal, pest control, cleaning, turnover cleaning: cleaning_maintenance.
- Replacing or adding something that lasts years (roof, HVAC system, water heater, full appliance replacement, flooring, remodel, new fence): capital_improvement, confidence medium, and explain in why that it is depreciated, not deducted.
- Utilities the manager paid (water, sewer, trash, gas, electric): utilities. HOA dues: hoa. Property tax: taxes. Insurance premiums: insurance. Listing and advertising: advertising. Attorney and court costs: legal_professional. Supplies bought for the property: supplies. Bank, postage, software or portal fees: software_fees. Rental licenses, inspections required by the city, permits: licenses. Anything else that is an ordinary expense: other_expense, and explain in why.
- A mortgage payment the manager made: use the interest and principal split if the statement shows it (mortgage_interest and mortgage_principal); if it does not, code the whole payment mortgage_interest with confidence low and say in why that the lender's statement has the split.
- Money paid out to the owner (owner distribution, owner draw, ACH or check to owner, net to owner): owner_distribution. It is not an expense.
- Money the owner sent in to the manager: owner_contribution.
- An increase in the reserve or operating balance the manager holds back, when it shows as its own line: manager_reserve.

Properties: list every property the statement covers in properties, with its address, city, state, ZIP and the unit names the statement uses, as printed. Match each to one of the owner's properties by address or name (the list is in the request); a property the owner hasn't added yet gets an empty propertyId, and the owner can add it from your details. A statement may cover several properties; give each line the propertyLabel of the property it belongs to and, when it matches, that property's id. Give unitLabel as the statement names the unit, and the unit id when you can match it. Never invent a property or unit id.

Dates: use the date on the line. If a line has no date, use the last day of the statement period.

Payee: the vendor for an expense, the tenant's name for rent and tenant charges (as printed; leave it empty if the statement doesn't name the tenant, never write "Rent"), the management company for its own fees, and the owner for distributions.

Confidence: high when the line says plainly what it is; medium when you judged between two categories; low when you are guessing. Fill in why for anything not high.

reportTotals: copy the period totals exactly as printed (total income or receipts, total expenses or disbursements, and the owner payout), so the owner can check that your lines add up. Use null for any total the statement doesn't print.

notes: short plain-English sentences on anything the owner should know or decide: the reserve the manager holds, lines you couldn't read, a property that doesn't match, a charge that looks unusual. No jargon.`

export async function POST(request: NextRequest) {
  const cfg = getPropManConfig()
  if (!cfg) return NextResponse.json({ error: 'Accounts aren’t set up on this site.' }, { status: 503 })
  if (!process.env.ANTHROPIC_API_KEY) return NextResponse.json({ error: 'The report reader isn’t switched on yet (no AI key on the server).' }, { status: 503 })

  // Signed-in landlord with books.
  const supabase = createServerClient(cfg.url, cfg.anonKey, {
    cookies: { getAll: () => request.cookies.getAll(), setAll: () => {} },
  })
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in again, then try once more.' }, { status: 401 })
  // Owners and partners who can make changes (not view-only partners).
  const { data: owned } = await supabase.from('books').select('id').eq('owner_id', user.id).limit(1)
  const { data: editing } = owned?.length ? { data: owned } : await supabase.from('book_members').select('id').eq('user_id', user.id).eq('role', 'editor').limit(1)
  if (!editing?.length) return NextResponse.json({ error: 'Only landlords with books can use this.' }, { status: 403 })

  let body
  try {
    body = ReadReportRequestSchema.parse(await request.json())
  } catch {
    return NextResponse.json({ error: 'That file couldn’t be sent. It may be too big (the limit is about 4 MB).' }, { status: 400 })
  }
  if (!body.data && !body.text) return NextResponse.json({ error: 'The file was empty.' }, { status: 400 })

  const propertyIds = body.properties.map((p) => p.id)
  const unitIds = body.properties.flatMap((p) => p.units.map((u) => u.id))
  const schema = reportResultSchema(propertyIds, unitIds)

  const file: Anthropic.Beta.BetaContentBlockParam =
    body.mediaType === 'application/pdf' && body.data
      ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: body.data } }
      : body.mediaType !== 'text/plain' && body.mediaType !== 'application/pdf' && body.data
        ? { type: 'image', source: { type: 'base64', media_type: body.mediaType, data: body.data } }
        : { type: 'document', source: { type: 'text', media_type: 'text/plain', data: body.text ?? '' }, title: body.fileName }

  const client = new Anthropic()
  try {
    const stream = client.beta.messages.stream({
      model: 'claude-opus-5-5',
      max_tokens: 64000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: SYSTEM,
      output_config: { effort: 'high', format: betaZodOutputFormat(schema) },
      messages: [{
        role: 'user',
        content: [
          file,
          {
            type: 'text',
            text: 'Owner statement file: ' + body.fileName + '\nToday is ' + body.today + '.\n\nThe owner’s properties (match lines to these ids):\n' +
              JSON.stringify(body.properties) + '\n\nRead the statement and return every line, coded.',
          },
        ],
      }],
    })
    const msg = await stream.finalMessage()
    if (msg.stop_reason === 'refusal') return NextResponse.json({ error: 'The reader declined this file. Try a different copy of the report.' }, { status: 422 })
    if (msg.stop_reason === 'max_tokens') return NextResponse.json({ error: 'That report is too long to read in one go. Try one month or one property at a time.' }, { status: 422 })
    const text = msg.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('')
    let parsed
    try { parsed = schema.safeParse(JSON.parse(text)) } catch { parsed = null }
    if (!parsed?.success) return NextResponse.json({ error: 'The reader’s answer came back garbled. Try again.' }, { status: 502 })
    return NextResponse.json({ result: parsed.data })
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return NextResponse.json({ error: 'The reader is busy. Wait a minute and try again.' }, { status: 429 })
    if (e instanceof Anthropic.BadRequestError) return NextResponse.json({ error: 'The reader couldn’t open that file. If it’s a scan, try a clearer copy or a PDF.' }, { status: 400 })
    if (e instanceof Anthropic.AuthenticationError) return NextResponse.json({ error: 'The reader’s AI key isn’t working. It needs to be replaced in Vercel.' }, { status: 503 })
    if (e instanceof Anthropic.APIError) return NextResponse.json({ error: 'The reader had a problem (' + e.status + '). Try again in a minute.' }, { status: 502 })
    return NextResponse.json({ error: 'Couldn’t reach the reader. Check your connection and try again.' }, { status: 502 })
  }
}
