'use client'

import Link from 'next/link'
import { useMemo, useState } from 'react'
import { Check, Copy, Mail, MessageSquare, Printer, RotateCcw, Trash2 } from 'lucide-react'
import { fmtDate, today } from '../_lib/dates'
import { LETTER_FIELDS, LETTER_KINDS, letterDefaults, letterLabel, writeLetter, type LetterFields } from '../_lib/letters'
import { addLetter, deleteLetter, restoreLetter, updateLetter, useDB } from '../_lib/store'
import type { Letter, LetterKind, Tenant } from '../_lib/types'
import { Modal } from './Modal'
import { useUI } from './ui'

type Via = Letter['via']

const HELP: Partial<Record<LetterKind, string>> = {
  late: 'A friendly reminder, not a formal “pay or quit” notice. Those have rules that vary by state.',
  entry: 'Most states require at least 24 hours’ notice before you go in (a few ask for 48).',
  renewal: 'Once they say yes, update the lease dates and rent on the tenant.',
}

/** Write a letter to a tenant: pick a kind, adjust the details, edit the text, send it. Sending logs it on the tenant. */
export function LetterSheet({ tenantId, kind: startKind, issueId, onClose }: { tenantId: string; kind?: LetterKind; issueId?: string; onClose: () => void }) {
  const db = useDB()
  const { toast } = useUI()
  const tenant = db.tenants.find((t) => t.id === tenantId)
  const issue = issueId ? db.issues.find((i) => i.id === issueId) : undefined
  const on = today()
  const [kind, setKindState] = useState<LetterKind>(startKind ?? 'late')
  const [fields, setFields] = useState<LetterFields>(() => (tenant ? letterDefaults(db, tenant, startKind ?? 'late', on, issue) : {}))
  const [subjectEdit, setSubjectEdit] = useState<string | null>(null)
  const [bodyEdit, setBodyEdit] = useState<string | null>(null)
  const [saved, setSaved] = useState<Letter | null>(null)
  const [copied, setCopied] = useState(false)

  const generated = useMemo(() => (tenant ? writeLetter(db, tenant, kind, fields, on) : { subject: '', body: '' }), [db, tenant, kind, fields, on])
  if (!tenant) return null
  const subject = subjectEdit ?? generated.subject
  const body = bodyEdit ?? generated.body
  const edited = bodyEdit !== null && bodyEdit !== generated.body

  const setKind = (k: LetterKind) => {
    setKindState(k)
    setFields(letterDefaults(db, tenant, k, on, issue))
    setSubjectEdit(null)
    setBodyEdit(null)
    setSaved(null)
  }
  const setField = (key: string, value: string) => setFields((f) => ({ ...f, [key]: value }))

  // Every send logs the letter once; sending again updates the logged copy.
  const log = (via: Via) => {
    const rec = { tenantId: tenant.id, kind, subject, body, sentOn: on, via, month: kind === 'late' ? fields.month : undefined, issueId: kind === 'entry' ? issue?.id : undefined }
    if (saved) { updateLetter(saved.id, rec); setSaved({ ...saved, ...rec }) }
    else setSaved(addLetter(rec))
  }

  const tel = tenant.phone.replace(/[^\d+]/g, '')
  const copy = async () => {
    if (await copyText(subject + '\n\n' + body)) { setCopied(true); log('copy') } else toast('Couldn’t copy. Select the text and copy it instead.')
  }

  const fieldsFor = LETTER_FIELDS[kind]
  const missing = !db.settings.contactPhone?.trim() || !db.settings.payInstructions?.trim()
  const entryTooSoon = kind === 'entry' && fields.date && fields.date <= on

  return (
    <Modal title={'Letter to ' + tenant.name} onClose={onClose} wide>
      <div className="db-form">
        <div className="db-chips" role="group" aria-label="Kind of letter">
          {LETTER_KINDS.map((k) => <button key={k.id} type="button" className="db-chip db-chip-sm" aria-pressed={kind === k.id} onClick={() => setKind(k.id)} title={k.hint}>{k.label}</button>)}
        </div>

        <div className="db-letter-fields">
          {fieldsFor.map((fd) => (
            <div key={fd.key} className="db-field" style={fd.type === 'textarea' || fd.key === 'reason' || fd.key === 'subject' ? { gridColumn: '1 / -1' } : undefined}>
              <label className="db-label" htmlFor={'lf-' + fd.key}>{fd.label}</label>
              {fd.type === 'textarea' ? (
                <textarea id={'lf-' + fd.key} className="db-input" rows={5} style={{ height: 'auto', paddingTop: 10 }} value={fields[fd.key] ?? ''} placeholder={fd.placeholder} onChange={(e) => setField(fd.key, e.target.value)} />
              ) : fd.type === 'money' ? (
                <div className="db-amount-wrap"><span className="db-amount-sym" style={{ fontSize: 15 }}>$</span><input id={'lf-' + fd.key} className="db-input db-num" style={{ paddingLeft: 26 }} inputMode="decimal" value={fields[fd.key] ?? ''} onChange={(e) => setField(fd.key, e.target.value)} /></div>
              ) : (
                <input id={'lf-' + fd.key} className={'db-input' + (fd.type === 'date' || fd.type === 'month' ? ' db-num' : '')} type={fd.type === 'date' ? 'date' : fd.type === 'month' ? 'month' : 'text'} value={fields[fd.key] ?? ''} placeholder={fd.placeholder} onChange={(e) => setField(fd.key, e.target.value)} autoComplete="off" />
              )}
              {fd.help && <div className="db-help">{fd.help}</div>}
            </div>
          ))}
        </div>
        {entryTooSoon && <div className="db-error" role="alert">That’s today or earlier. Give them notice first; most states require at least 24 hours.</div>}

        <div className="db-field">
          <label className="db-label" htmlFor="lt-subject">Subject</label>
          <input id="lt-subject" className="db-input" value={subject} onChange={(e) => setSubjectEdit(e.target.value)} />
        </div>
        <div className="db-field">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
            <label className="db-label" htmlFor="lt-body">Letter <span className="db-faint" style={{ fontWeight: 500 }}>(edit anything)</span></label>
            {edited && <button type="button" className="db-linkbtn" onClick={() => { setBodyEdit(null); setSubjectEdit(null) }}><RotateCcw size={12} /> Start over from the details</button>}
          </div>
          <textarea id="lt-body" className="db-input db-letter" rows={14} style={{ height: 'auto' }} value={body} onChange={(e) => setBodyEdit(e.target.value)} />
          {edited && <div className="db-help">You’ve edited the text, so changing the details above won’t rewrite it.</div>}
        </div>
        {HELP[kind] && <div className="db-help">{HELP[kind]}</div>}
        {missing && <div className="db-help">Add your phone number and how tenants pay in <Link href="/propman/settings#letters" onClick={onClose}>Settings</Link> so letters include them.</div>}

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          {tenant.email && <a className="db-btn db-btn-primary" href={'mailto:' + tenant.email + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body)} onClick={() => log('email')}><Mail /> Email</a>}
          {tel && <a className={'db-btn' + (tenant.email ? '' : ' db-btn-primary')} href={'sms:' + tel + '?&body=' + encodeURIComponent(body)} onClick={() => log('text')}><MessageSquare /> Text</a>}
          <button type="button" className="db-btn" onClick={() => void copy()}>{copied ? <Check /> : <Copy />} {copied ? 'Copied' : 'Copy'}</button>
          <button type="button" className="db-btn" onClick={() => { printLetter(subject, body); log('print') }}><Printer /> Print</button>
          <button type="button" className="db-btn db-btn-ghost" onClick={onClose}>{saved ? 'Done' : 'Cancel'}</button>
        </div>
        {saved && <div className="db-help" style={{ color: 'var(--db-income)' }}><Check size={13} style={{ verticalAlign: -2 }} /> Saved to {tenant.name}’s letters.</div>}
      </div>
    </Modal>
  )
}

/** A letter already sent: read it, send it again, or remove it from the log. */
export function LetterView({ letter, tenant, onClose }: { letter: Letter; tenant: Tenant; onClose: () => void }) {
  const { toast } = useUI()
  const [copied, setCopied] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const tel = tenant.phone.replace(/[^\d+]/g, '')
  const VIA: Record<Via, string> = { email: 'Emailed', text: 'Texted', copy: 'Copied', print: 'Printed' }
  return (
    <Modal title={letterLabel(letter.kind)} onClose={onClose} wide>
      <div className="db-form">
        <div className="db-sub">{VIA[letter.via]} to {tenant.name} on {fmtDate(letter.sentOn, { year: true })}</div>
        <div style={{ fontWeight: 650 }}>{letter.subject}</div>
        <pre className="db-letter">{letter.body}</pre>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {tenant.email && <a className="db-btn" href={'mailto:' + tenant.email + '?subject=' + encodeURIComponent(letter.subject) + '&body=' + encodeURIComponent(letter.body)}><Mail /> Email again</a>}
          {tel && <a className="db-btn" href={'sms:' + tel + '?&body=' + encodeURIComponent(letter.body)}><MessageSquare /> Text again</a>}
          <button type="button" className="db-btn" onClick={async () => setCopied(await copyText(letter.subject + '\n\n' + letter.body))}>{copied ? <Check /> : <Copy />} {copied ? 'Copied' : 'Copy'}</button>
          <button type="button" className="db-btn" onClick={() => printLetter(letter.subject, letter.body)}><Printer /> Print</button>
          {!confirm
            ? <button type="button" className="db-btn db-btn-ghost" onClick={() => setConfirm(true)}><Trash2 /> Remove</button>
            : <button type="button" className="db-btn db-btn-danger" onClick={() => { const l = deleteLetter(letter.id); onClose(); if (l) toast('Letter removed', { label: 'Undo', onClick: () => restoreLetter(l) }) }}>Yes, remove from log</button>}
        </div>
      </div>
    </Modal>
  )
}

/** Copy text: the clipboard API, or the older select-and-copy where that's blocked. */
async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true } catch { /* fall back */ }
  const ta = document.createElement('textarea')
  ta.value = text
  ta.setAttribute('readonly', '')
  ta.style.position = 'fixed'; ta.style.opacity = '0'
  document.body.appendChild(ta)
  ta.select()
  let ok = false
  try { ok = document.execCommand('copy') } catch { ok = false }
  ta.remove()
  return ok
}

function printLetter(subject: string, body: string) {
  const w = window.open('', '_blank')
  if (!w) return
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  w.document.write('<!doctype html><html><head><meta charset="utf-8"><title>' + esc(subject) + '</title><style>body{font:15px/1.6 Georgia,serif;margin:1in;color:#111}h1{font-size:16px;margin:0 0 24px}pre{font:13.5px/1.6 ui-monospace,Menlo,Consolas,monospace;white-space:pre-wrap;margin:0}</style></head><body><h1>' + esc(subject) + '</h1><pre>' + esc(body) + '</pre></body></html>')
  w.document.close()
  w.focus()
  w.print()
}
