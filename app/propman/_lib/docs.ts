// Files: every receipt, bill, lease and photo in the books, with whether it's been entered.
// Pure functions (no React) so the phone app can reuse them.

import { categoryById } from './categories'
import { daysBetween } from './dates'
import type { DB, Doc, DocKind, Issue, Transaction } from './types'

/** attention: needs a few words from you. entered: in the books. kept: just for the records. */
export type FileStatus = 'attention' | 'entered' | 'kept'

export interface FileItem {
  /** Doc id, or tx:/issue: + file id for files attached straight to an entry or repair. */
  key: string
  fileId: string
  doc?: Doc
  title: string
  kind: DocKind
  propertyId?: string
  /** YYYY-MM-DD: the date on it, else its entry's, else when it was added. Sets the tax year. */
  date: string
  status: FileStatus
  entries: Transaction[]
  issue?: Issue
  summary: string
}

export function fileItems(db: DB): FileItem[] {
  const byFile = new Map<string, Transaction[]>()
  for (const t of db.transactions) for (const f of t.files ?? []) byFile.set(f, [...(byFile.get(f) ?? []), t])
  const seen = new Set<string>()
  const out: FileItem[] = []

  for (const doc of db.docs) {
    seen.add(doc.fileId)
    const entries = byFile.get(doc.fileId) ?? []
    const first = entries[0]
    out.push({
      key: doc.id, fileId: doc.fileId, doc, kind: doc.kind,
      title: doc.read?.vendor || first?.payee || doc.name.replace(/\.[a-z0-9]+$/i, ''),
      // A receipt split between properties belongs to all of them.
      propertyId: doc.propertyId ?? (new Set(entries.map((t) => t.propertyId)).size === 1 ? first.propertyId : undefined),
      date: doc.read?.date || first?.date || doc.addedOn,
      status: entries.length ? 'entered' : doc.noEntry ? 'kept' : 'attention',
      entries, summary: doc.read?.summary ?? '',
    })
  }
  for (const [fileId, entries] of byFile) {
    if (seen.has(fileId)) continue
    seen.add(fileId)
    const t = entries[0]
    out.push({
      key: 'tx:' + fileId, fileId, kind: entries.length > 1 || t.kind === 'income' ? 'statement' : 'receipt', title: t.payee || categoryById(t.categoryId).name,
      propertyId: t.propertyId, date: t.date, status: 'entered', entries, summary: t.memo,
    })
  }
  for (const issue of db.issues) {
    for (const fileId of issue.files ?? []) {
      if (seen.has(fileId)) continue
      seen.add(fileId)
      out.push({
        key: 'issue:' + fileId, fileId, kind: 'photo', title: issue.title, propertyId: issue.propertyId,
        date: issue.reportedOn, status: 'kept', entries: [], issue, summary: 'Repair photo',
      })
    }
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || a.key.localeCompare(b.key))
}

export function needsAttention(db: DB): number {
  const used = new Set<string>()
  for (const t of db.transactions) for (const f of t.files ?? []) used.add(f)
  return db.docs.filter((d) => !d.noEntry && !used.has(d.fileId)).length
}

/** Entries already in the books that look like this file (same amount, close date): a bank import of the same purchase. */
export function matchesFor(db: DB, doc: Doc): Transaction[] {
  const total = doc.read?.total
  if (!total) return []
  const date = doc.read?.date || doc.addedOn
  const kind = doc.read?.direction === 'income' ? 'income' : 'expense'
  return db.transactions
    .filter((t) => t.kind === kind && t.amount === total && Math.abs(daysBetween(t.date, date)) <= 10 && !t.files?.includes(doc.fileId) && !t.loanId)
    .sort((a, b) => Math.abs(daysBetween(a.date, date)) - Math.abs(daysBetween(b.date, date)))
    .slice(0, 3)
}

/** One line on what's in the books for a file: "Repairs · $84.12" (or several). */
export function entryLine(entries: Transaction[]): string {
  if (!entries.length) return ''
  const total = entries.reduce((s, t) => s + (t.kind === 'income' ? t.amount : -t.amount), 0)
  const cats = [...new Set(entries.map((t) => categoryById(t.categoryId).name))]
  const money = '$' + (Math.abs(total) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return (cats.length > 2 ? cats.slice(0, 2).join(', ') + ' +' + (cats.length - 2) : cats.join(', ')) + ' · ' + (total < 0 ? '' : '+') + money + (entries.length > 1 ? ' in ' + entries.length + ' entries' : '')
}

/** What a file waiting in Files still needs, in a few words. */
export function attentionReason(doc: Doc): string {
  if (!doc.read) return 'Say what it is and which property'
  if (doc.read.direction === 'none') return 'Check where to keep it'
  if (!doc.propertyId) return 'Which property is it for?'
  return 'Check it and add it to the books'
}

/** Kind a reader result suggests, for files kept on their own. */
export const KEEP_KINDS: DocKind[] = ['lease', 'insurance', 'tax_form', 'statement', 'closing', 'photo', 'other']
