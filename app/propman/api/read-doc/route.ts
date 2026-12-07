/**
 * Reads one file for Files (a receipt, a bill, a lease, a tax form) with Claude: what it is, who it's
 * from, the date and total, and how it would go in the books. Nothing is saved here; the browser shows it
 * and the owner says where it goes. Signed-in owners and partners who can make changes only (it spends API credits).
 */
import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import { createServerClient } from '@supabase/ssr'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { getPropManConfig } from '@/lib/propman-config'
import { docResultSchema, ReadDocRequestSchema } from '../../_lib/docread-schema'

export const maxDuration = 120

const SYSTEM = `You sort paperwork for a small landlord who files IRS Schedule E. They take a photo of a receipt or upload a bill, lease or tax form, and you say what it is and how it goes in their books. They are not an accountant; your coding has to be right so their taxes are right.

Copy what is printed. Never invent a date, total or address. The total is the final amount paid or due, including tax.

Categories for expenses:
- repairs: fixing what broke or wore out (plumbing parts, a faucet, a lock, patching drywall, paint for touch-ups, a replacement part).
- supplies: small items kept on hand or used up (light bulbs, filters, batteries, cleaning supplies, smoke detectors, tools under a few hundred dollars).
- cleaning_maintenance: lawn, snow, pest control, cleaning services, routine upkeep services.
- capital_improvement: something that adds value or lasts years: a new roof, HVAC system, water heater, a full appliance, flooring, cabinets, a remodel, a fence, a large batch of building materials for a project. Use confidence medium and say in why that it is depreciated, not deducted all at once.
- utilities, insurance, taxes (property tax), hoa, advertising, legal_professional, management_fees, commissions, licenses, software_fees, auto_travel as their names say. other_expense if nothing fits, with why.
- A hardware-store receipt (Home Depot, Lowe's, Menards) is usually repairs or supplies. Look at the items; mixed carts go to the larger share and say so in why.
Income categories: rent, late_fees, pet_fees, app_fees, other_income, security_deposit.

Statements, leases, tax forms, insurance policies, closing papers and photos usually have direction none: they are kept for records, and the money in them is entered another way. An insurance premium bill or renewal invoice with an amount due is direction expense, category insurance. A property tax bill is direction expense, category taxes.

Property: only match one of the owner's properties when the document prints its address. Store receipts don't, so leave it empty. Never guess.

Keep summary to one short line in plain English.`

export async function POST(request: NextRequest) {
  const cfg = getPropManConfig()
  if (!cfg) return NextResponse.json({ error: 'Accounts aren’t set up on this site.' }, { status: 503 })
  if (!process.env.ANTHROPIC_API_KEY) return NextResponse.json({ error: 'The reader isn’t switched on yet (no AI key on the server).' }, { status: 503 })

  // The website signs in with cookies; the iPhone app sends its session as a Bearer token.
  const bearer = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1]
  const supabase: SupabaseClient = bearer
    ? createClient(cfg.url, cfg.anonKey, { global: { headers: { Authorization: 'Bearer ' + bearer } }, auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
    : createServerClient(cfg.url, cfg.anonKey, { cookies: { getAll: () => request.cookies.getAll(), setAll: () => {} } })
  const { data: { user } } = bearer ? await supabase.auth.getUser(bearer) : await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in again, then try once more.' }, { status: 401 })
  const { data: owned } = await supabase.from('books').select('id').eq('owner_id', user.id).limit(1)
  const { data: editing } = owned?.length ? { data: owned } : await supabase.from('book_members').select('id').eq('user_id', user.id).eq('role', 'editor').limit(1)
  if (!editing?.length) return NextResponse.json({ error: 'Only landlords with books can use this.' }, { status: 403 })

  let body
  try {
    body = ReadDocRequestSchema.parse(await request.json())
  } catch {
    return NextResponse.json({ error: 'That file couldn’t be sent. It may be too big (the limit is about 4 MB).' }, { status: 400 })
  }
  if (!body.data && !body.text) return NextResponse.json({ error: 'The file was empty.' }, { status: 400 })

  const schema = docResultSchema(body.properties.map((p) => p.id))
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
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: SYSTEM,
      output_config: { effort: 'medium', format: betaZodOutputFormat(schema) },
      messages: [{
        role: 'user',
        content: [file, {
          type: 'text',
          text: 'File: ' + body.fileName + '\nToday is ' + body.today + '.\n\nThe owner’s properties:\n' + JSON.stringify(body.properties) + '\n\nWhat is this, and how does it go in the books?',
        }],
      }],
    })
    const msg = await stream.finalMessage()
    if (msg.stop_reason === 'refusal') return NextResponse.json({ error: 'The reader declined this file.' }, { status: 422 })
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
