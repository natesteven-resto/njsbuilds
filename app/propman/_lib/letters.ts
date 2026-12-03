// Notices and letters to tenants, written from what's already in the books.
// Each kind has a few fields (prefilled, editable) and a template that turns them into plain text
// the landlord can copy, email, text or print. Sent letters are logged on the tenant.

import { addDays, addMonths, monthKey, today } from './dates'
import { fmtMoney, centsToInput, parseMoney } from './money'
import { lateFeeAmount, rentLines } from './reports'
import type { DB, Issue, LetterKind, Tenant } from './types'

export const LETTER_KINDS: { id: LetterKind; label: string; hint: string }[] = [
  { id: 'late', label: 'Late rent reminder', hint: 'What’s owed and when to pay it' },
  { id: 'renewal', label: 'Lease renewal offer', hint: 'New dates and rent' },
  { id: 'entry', label: 'Notice of entry', hint: 'When you’ll be coming in, and why' },
  { id: 'moveout', label: 'Move-out instructions', hint: 'Checklist, keys, deposit timing' },
  { id: 'welcome', label: 'Welcome letter', hint: 'Rent, how to pay, who to call' },
  { id: 'note', label: 'Blank letter', hint: 'Write your own' },
]

export const letterLabel = (k: LetterKind) => LETTER_KINDS.find((x) => x.id === k)?.label ?? 'Letter'

export type FieldType = 'date' | 'money' | 'text' | 'month' | 'textarea'
export interface FieldDef { key: string; label: string; type: FieldType; placeholder?: string; help?: string }

export const LETTER_FIELDS: Record<LetterKind, FieldDef[]> = {
  late: [
    { key: 'month', label: 'Rent for', type: 'month' },
    { key: 'owed', label: 'Balance due', type: 'money', help: 'Rent plus any late fee, minus what they’ve paid.' },
    { key: 'payBy', label: 'Pay by', type: 'date' },
  ],
  renewal: [
    { key: 'start', label: 'New lease starts', type: 'date' },
    { key: 'end', label: 'New lease ends', type: 'date' },
    { key: 'rent', label: 'New monthly rent', type: 'money' },
    { key: 'respondBy', label: 'Answer by', type: 'date' },
  ],
  entry: [
    { key: 'date', label: 'Date', type: 'date' },
    { key: 'from', label: 'From', type: 'text', placeholder: '9 AM' },
    { key: 'to', label: 'Until', type: 'text', placeholder: '12 PM' },
    { key: 'reason', label: 'Reason', type: 'text', placeholder: 'Fix the dishwasher leak' },
    { key: 'who', label: 'Who’s coming', type: 'text', placeholder: 'Me, or Ace Plumbing' },
  ],
  moveout: [
    { key: 'date', label: 'Move-out date', type: 'date' },
  ],
  welcome: [
    { key: 'date', label: 'Move-in date', type: 'date' },
  ],
  note: [
    { key: 'subject', label: 'Subject', type: 'text', placeholder: 'Water shut-off Tuesday' },
    { key: 'text', label: 'Message', type: 'textarea', placeholder: 'Write what you want to say. Greeting and sign-off are added for you.' },
  ],
}

export type LetterFields = Record<string, string>

function addressOf(db: DB, t: Tenant): string {
  const p = db.properties.find((x) => x.id === t.propertyId)
  if (!p) return ''
  const u = p.units.length > 1 ? p.units.find((x) => x.id === t.unitId)?.label : ''
  return [p.address || p.name, u ? (/^(unit|apt|#)/i.test(u) ? u : 'Unit ' + u) : ''].filter(Boolean).join(', ')
}

/** "Priya", "Tom & Jen", "Alvarez family". */
function firstName(t: Tenant): string {
  const n = t.name.replace(/^the\s+/i, '').trim()
  if (/\b(family|household)$/i.test(n)) return n.replace(/^./, (c) => c.toUpperCase())
  const words = n.split(/\s+/)
  if (/[&]|\band\b/i.test(n) && words.length > 2) return words.slice(0, -1).join(' ')
  return /^[A-Z]\.$/.test(words[0]) ? n : words[0]
}

/** "Thursday, December 3, 2026" */
export function longDate(s: string, weekday = false): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { ...(weekday ? { weekday: 'long' } : {}), month: 'long', day: 'numeric', year: 'numeric' })
}

const ordinal = (n: number) => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]) }
const unitRent = (db: DB, t: Tenant) => db.properties.find((p) => p.id === t.propertyId)?.units.find((u) => u.id === t.unitId)?.rent ?? 0

/** Starting values for a letter's fields. */
export function letterDefaults(db: DB, tenant: Tenant, kind: LetterKind, on: string = today(), issue?: Issue): LetterFields {
  switch (kind) {
    case 'late': {
      // The most recent month with money owed, else this month.
      const months = [monthKey(on), monthKey(addMonths(on, -1)), monthKey(addMonths(on, -2))]
      const line = months.map((m) => rentLines(db, m, on).find((l) => l.tenant.id === tenant.id)).find((l) => l && l.owed > 0)
      return { month: line ? monthKey(line.due) : monthKey(on), owed: line ? centsToInput(line.owed) : '', payBy: addDays(on, 3) }
    }
    case 'renewal': {
      const start = tenant.leaseEnd && tenant.leaseEnd >= on ? addDays(tenant.leaseEnd, 1) : addDays(on, 30)
      const respond = tenant.leaseEnd ? addDays(tenant.leaseEnd, -30) : addDays(on, 14)
      return { start, end: addDays(addMonths(start, 12), -1), rent: centsToInput(unitRent(db, tenant)), respondBy: respond > addDays(on, 7) ? respond : addDays(on, 7) }
    }
    case 'entry':
      return {
        date: issue?.scheduledFor && issue.scheduledFor > on ? issue.scheduledFor : addDays(on, 2),
        from: '9 AM', to: '12 PM',
        reason: issue ? issue.title.replace(/^./, (c) => c.toUpperCase()) : 'Routine inspection',
        who: issue?.vendor ? issue.vendor : 'Me',
      }
    case 'moveout':
      return { date: tenant.moveOut ?? tenant.leaseEnd ?? addDays(on, 30) }
    case 'welcome':
      return { date: tenant.leaseStart ?? on }
    case 'note':
      return { subject: '', text: '' }
  }
}

/** The subject line and body for a letter. */
export function writeLetter(db: DB, tenant: Tenant, kind: LetterKind, f: LetterFields, on: string = today()): { subject: string; body: string } {
  const s = db.settings
  const addr = addressOf(db, tenant)
  const hi = 'Hi ' + firstName(tenant) + ','
  const phone = s.contactPhone?.trim()
  const payHow = s.payInstructions?.trim()
  const sign = ['Thank you,', s.businessName || 'Your landlord', phone].filter(Boolean).join('\n')
  const lines = (...xs: (string | false | undefined | null)[]) => xs.filter((x) => x !== false && x !== undefined && x !== null).join('\n').replace(/\n{3,}/g, '\n\n').trim()
  const row = (label: string, amount: string) => '  ' + label + ' '.repeat(Math.max(2, 26 - label.length)) + amount

  switch (kind) {
    case 'late': {
      const month = /^\d{4}-\d{2}$/.test(f.month) ? new Date(Number(f.month.slice(0, 4)), Number(f.month.slice(5, 7)) - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) : 'this month'
      const line = /^\d{4}-\d{2}$/.test(f.month) ? rentLines(db, f.month, on).find((l) => l.tenant.id === tenant.id) : undefined
      const owed = parseMoney(f.owed) ?? 0
      const breakdown = line && line.rent + line.fee - line.paid === owed
        ? [row('Rent', fmtMoney(line.rent)), line.fee > 0 ? row('Late fee', fmtMoney(line.fee)) : '', line.paid > 0 ? row('Paid so far', '−' + fmtMoney(line.paid)) : '', row('Balance due', fmtMoney(owed))].filter(Boolean).join('\n')
        : row('Balance due', fmtMoney(owed))
      return {
        subject: 'Rent reminder: ' + month + (addr ? ' · ' + addr : ''),
        body: lines(
          hi, '',
          'This is a reminder that your rent for ' + month + ' hasn’t been paid in full. As of ' + longDate(on) + ':', '',
          breakdown, '',
          'Please pay the balance by ' + longDate(f.payBy, true) + '.' + (payHow ? ' ' + payHow : ''), '',
          'If you’ve already sent it, thank you, and please let me know so I can update my records. If something has come up, ' + (phone ? 'call or text me at ' + phone : 'reach out') + ' and we can talk about it.', '',
          sign,
        ),
      }
    }
    case 'renewal': {
      const now = unitRent(db, tenant)
      const next = parseMoney(f.rent) ?? now
      const diff = next - now
      return {
        subject: 'Your lease renewal' + (addr ? ' · ' + addr : ''),
        body: lines(
          hi, '',
          (tenant.leaseEnd ? 'Your lease at ' + addr + ' ends on ' + longDate(tenant.leaseEnd) + '. ' : '') + 'I’d like to offer you a renewal:', '',
          '  New lease:     ' + longDate(f.start) + ' to ' + longDate(f.end),
          '  Monthly rent:  ' + fmtMoney(next) + (diff > 0 ? ' (up ' + fmtMoney(diff) + ' from ' + fmtMoney(now) + ')' : diff < 0 ? ' (down from ' + fmtMoney(now) + ')' : ' (same as now)'), '',
          'Everything else in your lease stays the same. Please let me know by ' + longDate(f.respondBy, true) + ' whether you’d like to renew, and I’ll send the new lease to sign.', '',
          'Thank you for being a great tenant.', '',
          sign.replace(/^Thank you,/, 'Best,'),
        ),
      }
    }
    case 'entry': {
      const who = f.who.trim()
      const someoneElse = who && !/^(me|myself|i|landlord)$/i.test(who)
      return {
        subject: 'Notice of entry: ' + longDate(f.date) + (addr ? ' · ' + addr : ''),
        body: lines(
          hi, '',
          'I need to enter your home at ' + addr + ' on ' + longDate(f.date, true) + (f.from || f.to ? ', between ' + (f.from || 'morning') + ' and ' + (f.to || 'the end of the day') : '') + '.', '',
          'Reason: ' + (f.reason.trim() || 'Routine inspection') + '.',
          someoneElse ? who + ' will be doing the work.' : '', '',
          'You don’t need to be home. If this time doesn’t work for you, ' + (phone ? 'call or text me at ' + phone : 'let me know') + ' and we’ll find another.', '',
          sign,
        ),
      }
    }
    case 'moveout': {
      const days = s.depositReturnDays ?? 30
      const deposit = tenant.deposit ?? 0
      return {
        subject: 'Move-out on ' + longDate(f.date) + (addr ? ' · ' + addr : ''),
        body: lines(
          hi, '',
          'This confirms your move-out from ' + addr + ' on ' + longDate(f.date, true) + '. A few things so your deposit comes back quickly:', '',
          '  • Remove all belongings, furniture and trash.',
          '  • Clean the kitchen (including inside the oven and fridge), bathrooms and floors.',
          '  • Return every key, fob and garage opener by ' + longDate(f.date) + '.',
          '  • Send me your forwarding address.', '',
          'After you leave I’ll do a walk-through and send your deposit' + (deposit ? ' (' + fmtMoney(deposit) + ')' : '') + ', with an itemized list of anything taken out for damage beyond normal wear, within ' + days + ' days of move-out.', '',
          'It’s been a pleasure having you. ' + (phone ? 'Call or text me at ' + phone + ' with any questions.' : 'Let me know if you have any questions.'), '',
          sign,
        ),
      }
    }
    case 'welcome': {
      const rent = unitRent(db, tenant)
      const fee = lateFeeAmount(s, rent)
      const grace = s.graceDays ?? 0
      return {
        subject: 'Welcome to ' + (addr || 'your new home'),
        body: lines(
          'Welcome home, ' + firstName(tenant) + '!', '',
          'Here’s what you need to know about ' + addr + ':', '',
          '  • Move-in: ' + longDate(f.date, true),
          rent ? '  • Rent: ' + fmtMoney(rent) + ', due on the ' + ordinal(tenant.dueDay) + ' of each month.' + (fee > 0 ? ' A ' + fmtMoney(fee) + ' late fee applies if it isn’t paid ' + (grace ? 'within ' + grace + ' days.' : 'on time.') : '') : '',
          payHow ? '  • How to pay: ' + payHow : '',
          tenant.deposit ? '  • Security deposit: ' + fmtMoney(tenant.deposit) + ', held until you move out.' : '',
          '  • Repairs: ' + (phone ? 'call or text me at ' + phone : 'let me know right away') + '. For fire, gas smells or flooding, call 911 first.', '',
          'I’m glad to have you. Let me know if you need anything as you settle in.', '',
          sign.replace(/^Thank you,/, 'Best,'),
        ),
      }
    }
    case 'note':
      return {
        subject: f.subject.trim() || 'A note from ' + (s.businessName || 'your landlord'),
        body: lines(hi, '', f.text.trim(), '', sign),
      }
  }
}

/** The last letter of a kind sent to a tenant (optionally for a given month, for rent reminders). */
export function lastLetter(db: DB, tenantId: string, kind: LetterKind, since?: string) {
  return db.letters.filter((l) => l.tenantId === tenantId && l.kind === kind && (!since || l.sentOn >= since)).sort((a, b) => b.sentOn.localeCompare(a.sentOn))[0]
}

