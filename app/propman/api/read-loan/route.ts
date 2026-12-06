/**
 * Reads a mortgage statement or a Form 1098 with Claude and returns the loan details, so the owner
 * doesn't have to type them. Nothing is saved here; the browser fills the form and the owner checks it.
 * Signed-in owners and partners who can make changes only (it spends API credits).
 */
import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import { createServerClient } from '@supabase/ssr'
import { NextRequest, NextResponse } from 'next/server'
import { getPropManConfig } from '@/lib/propman-config'
import { LoanResultSchema, ReadLoanRequestSchema } from '../../_lib/loanread-schema'

export const maxDuration = 120

const SYSTEM = `You read mortgage documents for a small landlord: either a monthly mortgage statement or an IRS Form 1098 (Mortgage Interest Statement). Pull out exactly what is printed so their bookkeeping can split each payment into interest, principal and escrow.

Copy numbers exactly as printed; never estimate or calculate a number the document does not show (use null). Money is in dollars.

On a monthly statement: the principal balance is the unpaid or outstanding principal, not the payoff amount and not the escrow balance. The monthly payment is the full regular amount due (principal + interest + escrow), not including past-due amounts or fees. Escrow: give the monthly amounts for taxes and insurance if they are shown separately; if only a combined escrow amount is shown, give it as escrowTotal and add a note.

On a Form 1098: interestPaid is Box 1, startPrincipal is Box 2, taxYear is the year printed on the form. statementDate is December 31 of that year.

Notes are short sentences for a non-accountant. Mention anything they should check: an adjustable rate, a past-due amount, a rate or payment change coming, escrow not split.`

export async function POST(request: NextRequest) {
  const cfg = getPropManConfig()
  if (!cfg) return NextResponse.json({ error: 'Accounts aren’t set up on this site.' }, { status: 503 })
  if (!process.env.ANTHROPIC_API_KEY) return NextResponse.json({ error: 'The reader isn’t switched on yet (no AI key on the server).' }, { status: 503 })

  const supabase = createServerClient(cfg.url, cfg.anonKey, {
    cookies: { getAll: () => request.cookies.getAll(), setAll: () => {} },
  })
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in again, then try once more.' }, { status: 401 })
  const { data: owned } = await supabase.from('books').select('id').eq('owner_id', user.id).limit(1)
  const { data: editing } = owned?.length ? { data: owned } : await supabase.from('book_members').select('id').eq('user_id', user.id).eq('role', 'editor').limit(1)
  if (!editing?.length) return NextResponse.json({ error: 'Only landlords with books can use this.' }, { status: 403 })

  let body
  try {
    body = ReadLoanRequestSchema.parse(await request.json())
  } catch {
    return NextResponse.json({ error: 'That file couldn’t be sent. It may be too big (the limit is about 4 MB).' }, { status: 400 })
  }
  if (!body.data && !body.text) return NextResponse.json({ error: 'The file was empty.' }, { status: 400 })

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
      output_config: { effort: 'medium', format: betaZodOutputFormat(LoanResultSchema) },
      messages: [{
        role: 'user',
        content: [file, { type: 'text', text: 'File: ' + body.fileName + '\nToday is ' + body.today + '.\n\nRead this mortgage document.' }],
      }],
    })
    const msg = await stream.finalMessage()
    if (msg.stop_reason === 'refusal') return NextResponse.json({ error: 'The reader declined this file. Try a different copy.' }, { status: 422 })
    const text = msg.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('')
    let parsed
    try { parsed = LoanResultSchema.safeParse(JSON.parse(text)) } catch { parsed = null }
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
