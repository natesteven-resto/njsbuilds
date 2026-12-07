// Receipts by email: turning one inbound email (Postmark's JSON) into the files to keep.
// No secrets or database here, so it can be tested on its own.

export interface Attachment { Name?: string; Content?: string; ContentType?: string; ContentID?: string; ContentLength?: number }
export interface Inbound {
  FromFull?: { Email?: string; Name?: string }
  From?: string
  Subject?: string
  MailboxHash?: string
  OriginalRecipient?: string
  To?: string
  Cc?: string
  Bcc?: string
  ToFull?: { Email?: string; MailboxHash?: string }[]
  CcFull?: { Email?: string; MailboxHash?: string }[]
  HtmlBody?: string
  TextBody?: string
  Attachments?: Attachment[]
}

const TYPES: Record<string, string> = {
  'image/jpeg': 'image/jpeg', 'image/jpg': 'image/jpeg', 'image/pjpeg': 'image/jpeg', 'image/png': 'image/png', 'image/webp': 'image/webp',
  'image/gif': 'image/gif', 'image/heic': 'image/heic', 'application/pdf': 'application/pdf',
}
const CODE = /^[0-9a-f]{32}$/

export function findCode(m: Inbound): string | null {
  const hashes = [m.MailboxHash, ...(m.ToFull ?? []).map((t) => t.MailboxHash), ...(m.CcFull ?? []).map((t) => t.MailboxHash)]
  for (const h of hashes) if (h && CODE.test(h.toLowerCase())) return h.toLowerCase()
  for (const s of [m.OriginalRecipient, m.To, m.Cc, m.Bcc]) {
    const hit = s?.match(/\+([0-9a-f]{32})@/i)
    if (hit) return hit[1].toLowerCase()
  }
  return null
}

const cleanName = (s: string) => s.replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Emailed receipt'

/** The email itself as a file, locked down so it can't run anything when opened. */
function bodyFile(m: Inbound): { name: string; mime: string; data: string } | null {
  const name = cleanName((m.Subject ?? '').replace(/^\s*((fwd?|fw)\s*:\s*)+/i, ''))
  if (m.HtmlBody?.trim()) {
    const guard = '<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src https: data:; style-src \'unsafe-inline\' https:; font-src https: data:">'
    return { name: name + '.html', mime: 'text/html', data: Buffer.from(guard + m.HtmlBody, 'utf8').toString('base64') }
  }
  if (m.TextBody?.trim()) return { name: name + '.txt', mime: 'text/plain', data: Buffer.from(m.TextBody, 'utf8').toString('base64') }
  return null
}


export interface MailFile { name: string; mime: string; data: string }

/** The attachments worth keeping, or the email itself when there are none (most e-receipts). */
export function filesFromEmail(m: Inbound): MailFile[] {
  const files: MailFile[] = (m.Attachments ?? [])
    .map((a) => ({ a, mime: TYPES[(a.ContentType ?? '').toLowerCase().split(';')[0].trim()] }))
    // Skip logos and icons pasted into the email body.
    .filter(({ a, mime }) => mime && a.Content && a.Name && !(a.ContentID && mime.startsWith('image/') && (a.ContentLength ?? a.Content.length * 0.75) < 60_000))
    .slice(0, 10)
    .map(({ a, mime }) => ({ name: cleanName(a.Name!.replace(/\.[^.]+$/, '')) + (a.Name!.match(/\.[a-z0-9]{2,5}$/i)?.[0] ?? ''), mime, data: a.Content! }))
  if (!files.length) {
    const body = bodyFile(m)
    if (body) files.push(body)
  }
  return files
}
