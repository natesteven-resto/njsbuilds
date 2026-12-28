/**
 * Money — reaching the owner. Email today; the same notifications table feeds
 * phone push once the iPhone app exists.
 */

import 'server-only'

import { Resend } from 'resend'

import { getMoneyDb, siteOrigin } from './config'
import type { AuditReport } from './types'
import { usd } from './util'

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)

async function send(to: string, subject: string, html: string): Promise<boolean> {
  const key = process.env.RESEND_API_KEY
  if (!key || !to) return false
  const from = process.env.MONEY_EMAIL_FROM || 'Money <transfers@restoreports.com>'
  const { error } = await new Resend(key).emails.send({ from, to, subject, html })
  if (error) console.error('[money] email failed', error.message)
  return !error
}

/** The owner's chosen address, or the sign-in address when none was set. */
export const recipient = (reportEmail: string) => reportEmail.trim() || getMoneyDb()?.ownerEmail || ''

const shell = (body: string, cta: { label: string; path: string }) => `
<div style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#14171c;line-height:1.5">
  ${body}
  <p style="margin:28px 0 0"><a href="${siteOrigin()}${cta.path}" style="background:#14171c;color:#fff;text-decoration:none;padding:11px 18px;border-radius:8px;font-weight:600;display:inline-block">${esc(cta.label)}</a></p>
  <p style="color:#6b7280;font-size:12px;margin-top:28px">Sent by your Money app. It reads your accounts and never moves money.</p>
</div>`

export function emailReport(to: string, r: AuditReport): Promise<boolean> {
  const actions = r.actions.slice(0, 5).map((a) =>
    `<li style="margin-bottom:10px"><strong>${esc(a.title)}</strong>${a.monthlyImpact ? ` <span style="color:#0f7a4a">(${esc(usd(a.monthlyImpact))}/mo)</span>` : ''}<br><span style="color:#4b5563">${esc(a.detail)}</span></li>`).join('')
  const body = `
  <p style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#6b7280;margin:0 0 6px">Monday money report</p>
  <h1 style="font-size:22px;line-height:1.25;margin:0 0 12px">${esc(r.headline)}</h1>
  <p style="margin:0 0 18px">${esc(r.summary)}</p>
  ${actions ? `<h2 style="font-size:15px;margin:0 0 8px">Do this week</h2><ol style="padding-left:20px;margin:0">${actions}</ol>` : ''}
  <p style="margin:18px 0 0;color:#374151">${esc(r.debtNote)}</p>`
  return send(to, `Money: ${r.headline}`, shell(body, { label: 'Open the full report', path: '/money/audits' }))
}

export function emailQuestions(to: string, questions: string[]): Promise<boolean> {
  if (!questions.length) return Promise.resolve(false)
  const list = questions.slice(0, 8).map((q) => `<li style="margin-bottom:8px">${esc(q)}</li>`).join('')
  const body = `
  <h1 style="font-size:20px;margin:0 0 12px">${questions.length === 1 ? 'One quick question' : `${questions.length} quick questions`}</h1>
  <ul style="padding-left:20px;margin:0">${list}</ul>
  <p style="color:#4b5563;margin:14px 0 0">One tap each. Your answers make every report after this more accurate.</p>`
  return send(to, questions.length === 1 ? `Money: ${questions[0]}` : `Money: ${questions.length} things to check`, shell(body, { label: 'Answer them', path: '/money/inbox' }))
}
