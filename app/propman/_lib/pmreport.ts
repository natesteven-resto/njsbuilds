'use client'

// Property manager reports: turn whatever file the owner has into something the reader can take
// (PDF and photos as-is, spreadsheets and documents as text), send it, and line the answer up
// against the books (duplicates, totals) for review.

import { strFromU8, unzipSync } from 'fflate'
import { addDays } from './dates'
import { currentTenant } from './reports'
import type { ReadReportRequest, ReportLine, ReportProperty, ReportResult } from './pmreport-schema'
import type { LoanResult, ReadLoanRequest } from './loanread-schema'
import type { DocProperty, DocResult, ReadDocRequest } from './docread-schema'
import type { DB, Transaction } from './types'

// Vercel takes request bodies up to 4.5 MB; base64 adds a third.
const MAX_BINARY = 3_200_000

export type Prepared = Pick<ReadReportRequest, 'fileName' | 'mediaType' | 'data' | 'text'>

/** Read a file into the shape the reader takes, or explain why we can't. */
export async function prepareFile(file: File): Promise<Prepared | { error: string }> {
  const name = file.name
  const ext = (name.match(/\.([a-z0-9]+)$/i)?.[1] ?? '').toLowerCase()
  const type = file.type

  if (type === 'application/pdf' || ext === 'pdf') {
    if (file.size > MAX_BINARY) return { error: name + ' is too big to send (over 3 MB). Try printing just the statement pages to a new PDF.' }
    return { fileName: name, mediaType: 'application/pdf', data: await toBase64(file) }
  }
  if (type.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'heif'].includes(ext)) {
    const jpeg = await shrinkImage(file)
    if (!jpeg) return { error: 'Couldn’t open that photo. On iPhone, share it as a JPEG, or take a screenshot of it.' }
    return { fileName: name, mediaType: 'image/jpeg', data: await toBase64(jpeg) }
  }
  if (ext === 'xlsx' || ext === 'xlsm' || type === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') {
    const text = xlsxToText(new Uint8Array(await file.arrayBuffer()))
    return text ? { fileName: name, mediaType: 'text/plain', text } : { error: 'Couldn’t read that spreadsheet. Try saving it as a PDF or CSV.' }
  }
  if (ext === 'xls') return { error: 'That’s an old-style Excel file. Open it and save it as .xlsx, CSV or PDF, then try again.' }
  if (ext === 'docx') {
    const text = docxToText(new Uint8Array(await file.arrayBuffer()))
    return text ? { fileName: name, mediaType: 'text/plain', text } : { error: 'Couldn’t read that Word file. Try saving it as a PDF.' }
  }
  if (['csv', 'tsv', 'txt', 'text', 'eml', 'html', 'htm', 'json', 'xml', 'md'].includes(ext) || type.startsWith('text/')) {
    let text = await file.text()
    if (ext === 'html' || ext === 'htm' || type === 'text/html' || /^\s*<(!doctype|html)/i.test(text)) text = htmlToText(text)
    if (!text.trim()) return { error: name + ' is empty.' }
    if (text.length > 600_000) return { error: name + ' is too long to read in one go. Try one month at a time.' }
    return { fileName: name, mediaType: 'text/plain', text }
  }
  return { error: 'PropMan can’t read ' + (ext ? '.' + ext + ' files' : 'that kind of file') + ' yet. A PDF, photo, spreadsheet or CSV of the report works.' }
}

export async function readReport(prepared: Prepared, properties: ReportProperty[], today: string): Promise<{ result: ReportResult } | { error: string }> {
  let res: Response
  try {
    res = await fetch('/propman/api/read-report', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...prepared, properties, today } satisfies ReadReportRequest),
    })
  } catch {
    return { error: 'Couldn’t reach PropMan. Check your connection and try again.' }
  }
  const json = await res.json().catch(() => null) as { result?: ReportResult; error?: string } | null
  if (res.status === 413) return { error: 'That file is too big to send. Try a smaller PDF or one month at a time.' }
  if (!res.ok || !json?.result) return { error: json?.error ?? 'Something went wrong reading the report (' + res.status + ').' }
  return { result: json.result }
}

export function reportProperties(db: DB): ReportProperty[] {
  return db.properties.filter((p) => !p.archived).map((p) => ({
    id: p.id, name: p.name, address: p.address, city: p.city, state: p.state,
    units: p.units.map((u) => ({ id: u.id, name: u.label })),
  }))
}

// ── Review ───────────────────────────────────────────────────────

export interface ReviewLine extends ReportLine {
  key: string
  include: boolean
  /** Cents. */
  cents: number
  /** An entry already in the books that looks like this one. */
  duplicateOf?: Transaction
}

/** The account name for everything a manager pays or collects. "Managed by …" also keeps their bills off your 1099s. */
export const managerAccount = (manager: string) => 'Managed by ' + (manager.trim() || 'property manager')

const GENERIC_PAYEE = /^(rent|rents|rental income|rent income|income|tenant|tenants|resident|late fees?|pet fees?|other income|)$/i
const TENANT_PAID = new Set(['rent', 'late_fees', 'pet_fees', 'app_fees', 'other_income'])

/** For rent and tenant charges the report didn't name a tenant for: the tenant living in that unit on that date. */
export function tenantFor(db: DB, l: { kind: string; categoryId: string; propertyId: string; unitId: string; date: string; payee: string }): { name: string; id: string } | null {
  if (l.kind !== 'income' || !TENANT_PAID.has(l.categoryId) || !l.propertyId) return null
  const p = db.properties.find((x) => x.id === l.propertyId)
  const unitId = l.unitId || (p && p.units.length === 1 ? p.units[0].id : '')
  if (!unitId) return null
  const t = currentTenant(db.tenants, unitId, l.date) ?? currentTenant(db.tenants, unitId)
  if (!t) return null
  const named = l.payee.trim().toLowerCase()
  if (!GENERIC_PAYEE.test(l.payee.trim()) && !t.name.toLowerCase().split(/\s+/).some((w) => w.length > 2 && named.includes(w))) return null
  return { name: t.name, id: t.id }
}

export function toReview(result: ReportResult, db: DB): ReviewLine[] {
  const account = managerAccount(result.manager)
  const used = new Set<string>()
  return result.lines.map((l, i) => {
    const cents = Math.round(Math.abs(l.amount) * 100)
    const date = /^\d{4}-\d{2}-\d{2}$/.test(l.date) ? l.date : result.periodEnd || l.date
    // Same property, amount and category within 5 days. Prefer one from this manager's account.
    const dup = db.transactions
      .filter((t) => !used.has(t.id) && t.propertyId === l.propertyId && t.amount === cents && t.kind === l.kind && t.categoryId === l.categoryId &&
        t.date >= addDays(date, -5) && t.date <= addDays(date, 5))
      .sort((a, b) => Number(b.account === account) - Number(a.account === account))[0]
    if (dup) used.add(dup.id)
    const who = GENERIC_PAYEE.test(l.payee.trim()) ? tenantFor(db, { ...l, date }) : null
    return { ...l, payee: who ? who.name : l.payee, date, key: String(i), cents, include: !dup && cents > 0, duplicateOf: dup }
  })
}

export interface ReportCheck { label: string; ours: number; theirs: number | null }

/** Compare our lines to the totals printed on the report (cents). */
export function checkTotals(result: ReportResult, lines: ReviewLine[]): ReportCheck[] {
  const sum = (f: (l: ReviewLine) => boolean) => lines.filter(f).reduce((a, l) => a + l.cents, 0)
  const cents = (n: number | null) => (n == null ? null : Math.round(Math.abs(n) * 100))
  return [
    { label: 'Money in', ours: sum((l) => l.kind === 'income'), theirs: cents(result.reportTotals.income) },
    { label: 'Money out', ours: sum((l) => l.kind === 'expense' && l.categoryId !== 'owner_distribution'), theirs: cents(result.reportTotals.expenses) },
    { label: 'Paid to you', ours: sum((l) => l.categoryId === 'owner_distribution'), theirs: cents(result.reportTotals.ownerPayout) },
  ]
}

export function toTransactions(result: ReportResult, lines: ReviewLine[], fileId?: string, db?: DB): Omit<Transaction, 'id' | 'createdAt' | 'updatedAt'>[] {
  const account = managerAccount(result.manager)
  const period = result.periodStart && result.periodEnd ? ' (' + result.manager + ' statement ' + result.periodStart + ' to ' + result.periodEnd + ')' : ' (' + result.manager + ' statement)'
  return lines.filter((l) => l.include && l.propertyId && l.cents > 0).map((l) => {
    // Lines moved to a property added during review get their tenant here.
    const who = db ? tenantFor(db, l) : null
    return {
    date: l.date,
    propertyId: l.propertyId,
    unitId: l.unitId || undefined,
    kind: l.kind,
    categoryId: l.categoryId,
    amount: l.cents,
    payee: who && GENERIC_PAYEE.test(l.payee.trim()) ? who.name : l.payee,
    tenantId: who?.id,
    memo: l.description + period,
    account,
    files: fileId ? [fileId] : undefined,
  }})
}

// ── File helpers ─────────────────────────────────────────────────

async function toBase64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer())
  let s = ''
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000))
  return btoa(s)
}

/** Photos: at most 2000px on the long side, as JPEG, so they're quick to send and still readable. */
async function shrinkImage(file: File): Promise<Blob | null> {
  try {
    const bmp = await createImageBitmap(file)
    const scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bmp.width * scale)
    canvas.height = Math.round(bmp.height * scale)
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
    return await new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.88))
  } catch {
    return null
  }
}

function htmlToText(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  doc.querySelectorAll('script,style').forEach((n) => n.remove())
  // Keep table rows on their own lines with cells separated, so statements in emails stay readable.
  doc.querySelectorAll('td,th').forEach((n) => n.append('\t'))
  doc.querySelectorAll('tr,p,div,br,li,h1,h2,h3,h4').forEach((n) => n.append('\n'))
  return (doc.body.textContent ?? '').replace(/[ \t]*\n\s*\n+/g, '\n').trim()
}

const xml = (s: string) => new DOMParser().parseFromString(s, 'application/xml')

/** Spreadsheets: every sheet as tab-separated rows, dates as YYYY-MM-DD. */
export function xlsxToText(bytes: Uint8Array): string {
  let files: Record<string, Uint8Array>
  try { files = unzipSync(bytes) } catch { return '' }
  const get = (p: string) => (files[p] ? strFromU8(files[p]) : '')
  const shared = [...xml(get('xl/sharedStrings.xml')).getElementsByTagName('si')].map((si) => [...si.getElementsByTagName('t')].map((t) => t.textContent ?? '').join(''))

  // Which cell styles are dates, so serial numbers come out as dates.
  const styles = xml(get('xl/styles.xml'))
  const custom = new Map([...styles.getElementsByTagName('numFmt')].map((n) => [n.getAttribute('numFmtId'), n.getAttribute('formatCode') ?? '']))
  const xfs = styles.getElementsByTagName('cellXfs')[0]
  const dateStyle = xfs ? [...xfs.getElementsByTagName('xf')].map((xf) => {
    const id = parseInt(xf.getAttribute('numFmtId') ?? '0', 10)
    return (id >= 14 && id <= 22) || (id >= 45 && id <= 47) || /(^|[^"\\])[dmy]{1,4}/i.test((custom.get(String(id)) ?? '').replace(/"[^"]*"/g, ''))
  }) : []

  const wb = xml(get('xl/workbook.xml'))
  const rels = xml(get('xl/_rels/workbook.xml.rels'))
  const target = new Map([...rels.getElementsByTagName('Relationship')].map((r) => [r.getAttribute('Id'), r.getAttribute('Target') ?? '']))
  const out: string[] = []
  for (const sheet of [...wb.getElementsByTagName('sheet')]) {
    const rid = sheet.getAttribute('r:id') ?? sheet.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id')
    let path = target.get(rid) ?? ''
    path = path.startsWith('/') ? path.slice(1) : 'xl/' + path.replace(/^\.\//, '')
    const doc = xml(get(path))
    const rows: string[] = []
    for (const row of [...doc.getElementsByTagName('row')]) {
      const cells: string[] = []
      for (const c of [...row.getElementsByTagName('c')]) {
        const col = colIndex(c.getAttribute('r') ?? '')
        const t = c.getAttribute('t')
        const v = c.getElementsByTagName('v')[0]?.textContent ?? ''
        let val = t === 's' ? shared[parseInt(v, 10)] ?? ''
          : t === 'inlineStr' ? [...c.getElementsByTagName('t')].map((x) => x.textContent ?? '').join('')
          : v
        const s = parseInt(c.getAttribute('s') ?? '-1', 10)
        if (!t && v && dateStyle[s] && /^\d+(\.\d+)?$/.test(v)) val = serialDate(parseFloat(v))
        const at = col >= 0 ? col : cells.length
        cells[at] = val.replace(/[\t\n\r]+/g, ' ')
      }
      if (cells.some((x) => x?.trim())) rows.push(Array.from(cells, (x) => x ?? '').join('\t'))
    }
    if (rows.length) out.push('Sheet: ' + (sheet.getAttribute('name') ?? '') + '\n' + rows.join('\n'))
  }
  return out.join('\n\n')
}

function colIndex(ref: string): number {
  const letters = ref.match(/^[A-Z]+/)?.[0]
  if (!letters) return -1
  let n = 0
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n - 1
}

function serialDate(serial: number): string {
  const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(serial) * 86400000)
  return d.toISOString().slice(0, 10)
}

/** Word documents: paragraphs and table cells as text. */
export function docxToText(bytes: Uint8Array): string {
  let files: Record<string, Uint8Array>
  try { files = unzipSync(bytes, { filter: (f) => f.name === 'word/document.xml' }) } catch { return '' }
  const doc = files['word/document.xml'] ? xml(strFromU8(files['word/document.xml'])) : null
  if (!doc) return ''
  const out: string[] = []
  for (const p of [...doc.getElementsByTagName('w:p')]) {
    const line = [...p.getElementsByTagName('w:t')].map((t) => t.textContent ?? '').join('')
    const inCell = p.parentElement?.tagName === 'w:tc'
    if (inCell && out.length && p.parentElement?.previousElementSibling?.tagName === 'w:tc') out[out.length - 1] += '\t' + line
    else out.push(line)
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

/** Rows from earlier manager imports whose payee is just "Rent": put the tenant's name on them. */
export function rentPayeeFixes(db: DB): Map<string, { payee: string; tenantId: string }> {
  const out = new Map<string, { payee: string; tenantId: string }>()
  for (const t of db.transactions) {
    if (!/^managed by /i.test(t.account.trim()) || !GENERIC_PAYEE.test(t.payee.trim())) continue
    const who = tenantFor(db, { kind: t.kind, categoryId: t.categoryId, propertyId: t.propertyId, unitId: t.unitId ?? '', date: t.date, payee: t.payee })
    if (who) out.set(t.id, { payee: who.name, tenantId: who.id })
  }
  return out
}

/** Read a mortgage statement or Form 1098 (see api/read-loan). */
export async function readLoanDoc(file: File, today: string): Promise<{ result: LoanResult } | { error: string }> {
  const prepared = await prepareFile(file)
  if ('error' in prepared) return prepared
  let res: Response
  try {
    res = await fetch('/propman/api/read-loan', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...prepared, today } satisfies ReadLoanRequest),
    })
  } catch {
    return { error: 'Couldn’t reach PropMan. Check your connection and try again.' }
  }
  const json = await res.json().catch(() => null) as { result?: LoanResult; error?: string } | null
  if (res.status === 413) return { error: 'That file is too big to send. Try a smaller PDF or a photo of the first page.' }
  if (!res.ok || !json?.result) return { error: json?.error ?? 'Something went wrong reading it (' + res.status + ').' }
  return { result: json.result }
}

/** Read one file for Files: what it is, who from, date, total, and how it goes in the books. */
export async function readDocFile(file: File | Blob, name: string, db: DB, today: string): Promise<{ result: DocResult } | { error: string }> {
  const prepared = await prepareFile(file instanceof File ? file : new File([file], name, { type: file.type }))
  if ('error' in prepared) return prepared
  const properties: DocProperty[] = db.properties.filter((p) => !p.archived).map((p) => ({ id: p.id, name: p.name, address: p.address, city: p.city }))
  let res: Response
  try {
    res = await fetch('/propman/api/read-doc', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...prepared, properties, today } satisfies ReadDocRequest),
    })
  } catch {
    return { error: 'Couldn’t reach PropMan. Check your connection and try again.' }
  }
  const json = await res.json().catch(() => null) as { result?: DocResult; error?: string } | null
  if (res.status === 413) return { error: 'That file is too big to read. Try a photo of the first page.' }
  if (!res.ok || !json?.result) return { error: json?.error ?? 'Something went wrong reading it (' + res.status + ').' }
  return { result: json.result }
}
