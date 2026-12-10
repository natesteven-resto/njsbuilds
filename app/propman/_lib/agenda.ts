// The "secretary": turns the books, tenants, issues and reminders into one list of things that need you.
// Pure functions — no React — so the iPhone app and a future email digest can reuse them.

import { addMonths, daysBetween, fmtDate, monthKey, monthLabel, relDay, today } from './dates'
import { fmtMoney } from './money'
import { depositsDue } from './deposits'
import { needsAttention } from './docs'
import { loanThisMonth } from './loans'
import { currentTenant, isManaged, rentLines, type RentLine } from './reports'
import type { DB, Issue, Property, Reminder, Tenant, Unit } from './types'

export type AgendaTone = 'urgent' | 'soon' | 'info'
export type AgendaKind = 'rent' | 'lease' | 'issue' | 'reminder' | 'vacancy' | 'deposit' | 'loan' | 'files'

export interface AgendaItem {
  id: string
  kind: AgendaKind
  tone: AgendaTone
  title: string
  detail: string
  /** Sort key within a tone; earlier first. */
  date: string
  property?: Property
  href?: string
  rent?: RentLine
  reminder?: Reminder
  issue?: Issue
}

const LEASE_WARN_DAYS = 60
const REMINDER_WARN_DAYS = 7

function unitName(p: Property, u?: Unit): string {
  if (!u || p.units.length === 1) return p.name
  return p.name + ' · ' + u.label
}

export function buildAgenda(db: DB, on: string = today()): AgendaItem[] {
  const items: AgendaItem[] = []
  const props = new Map(db.properties.filter((p) => !p.archived).map((p) => [p.id, p]))

  // Rent
  for (const line of rentLines(db, monthKey(on), on)) {
    if (line.state === 'paid' || line.state === 'upcoming') continue
    const daysLate = daysBetween(line.due, on)
    items.push({
      id: 'rent:' + line.unit.id,
      kind: 'rent',
      tone: on > line.lateOn ? 'urgent' : 'soon',
      title: line.tenant.name + ' owes ' + fmtMoney(line.owed, { cents: false }),
      detail: unitName(line.property, line.unit) + ' · ' + (daysLate === 0 ? 'due today' : 'due ' + fmtDate(line.due) + ' (' + daysLate + (daysLate === 1 ? ' day' : ' days') + ' ago)')
        + (line.fee > 0 ? ' · includes ' + fmtMoney(line.fee, { cents: false }) + ' late fee' : '')
        + (line.paid > 0 ? ' · ' + fmtMoney(line.paid, { cents: false }) + ' paid' : ''),
      date: line.due,
      property: line.property,
      rent: line,
    })
  }

  // Deposits to settle after a move-out (a manager holds and returns the deposits on the places they run)
  for (const d of depositsDue(db, on)) {
    const p = props.get(d.tenant.propertyId)
    if (!p || isManaged(p)) continue
    const u = p.units.find((x) => x.id === d.tenant.unitId)
    items.push({
      id: 'deposit:' + d.tenant.id,
      kind: 'deposit',
      tone: d.daysLeft <= 7 ? 'urgent' : 'soon',
      title: 'Settle ' + d.tenant.name + '’s ' + fmtMoney(d.held, { cents: false }) + ' deposit',
      detail: unitName(p, u) + ' · moved out ' + fmtDate(d.tenant.moveOut!) + ' · ' + (d.daysLeft < 0 ? 'was due back ' + fmtDate(d.dueBy) : 'due back by ' + fmtDate(d.dueBy) + ' (' + d.daysLeft + (d.daysLeft === 1 ? ' day' : ' days') + ' left)'),
      date: d.dueBy,
      property: p,
      href: '/propman/tenants/' + d.tenant.id + '#deposit',
    })
  }

  // Mortgage payments not recorded a week after they were due (FYI: often they come in with the bank import).
  for (const l of db.loans) {
    const p = props.get(l.propertyId)
    if (!p || l.closed) continue
    const m = loanThisMonth(db, l, on)
    if (m.paid || !m.due || daysBetween(m.due, on) < 7) continue
    items.push({
      id: 'loan:' + l.id,
      kind: 'loan',
      tone: 'info',
      title: 'Record the ' + monthLabel(monthKey(on)).split(' ')[0] + ' mortgage payment',
      detail: p.name + ' · ' + l.lender + ' · ' + fmtMoney(l.payment) + ' was due ' + fmtDate(m.due) + '. Add it on the property, or bring it in with a bank import.',
      date: m.due,
      property: p,
      href: '/propman/properties/' + p.id,
    })
  }

  // Leases (a manager handles renewals on the places they run)
  for (const t of db.tenants) {
    const p = props.get(t.propertyId)
    if (!p || isManaged(p) || !t.leaseEnd || t.moveOut) continue
    if (currentTenant(db.tenants, t.unitId, on)?.id !== t.id) continue
    const days = daysBetween(on, t.leaseEnd)
    if (days > LEASE_WARN_DAYS) continue
    const u = p.units.find((x) => x.id === t.unitId)
    items.push({
      id: 'lease:' + t.id,
      kind: 'lease',
      tone: days <= 30 ? 'urgent' : 'soon',
      title: days < 0 ? t.name + '’s lease ended ' + relDay(t.leaseEnd, on) : t.name + '’s lease ends ' + relDay(t.leaseEnd, on),
      detail: unitName(p, u) + ' · ' + (days < 0 ? 'Now month-to-month? Renew, or record the move-out.' : 'Renew, raise rent, or give notice.'),
      date: t.leaseEnd,
      property: p,
      href: '/propman/tenants/' + t.id,
    })
  }

  // Issues
  for (const i of db.issues) {
    const p = props.get(i.propertyId)
    if (!p || i.status === 'done') continue
    const u = i.unitId ? p.units.find((x) => x.id === i.unitId) : undefined
    const age = daysBetween(i.reportedOn, on)
    let tone: AgendaTone | null = null
    let detail = unitName(p, u)
    if (i.status === 'scheduled' && i.scheduledFor) {
      const until = daysBetween(on, i.scheduledFor)
      if (until < 0) { tone = 'urgent'; detail += ' · was scheduled ' + relDay(i.scheduledFor, on) + ' — did it happen?' }
      else if (until <= 2) { tone = 'soon'; detail += ' · scheduled ' + relDay(i.scheduledFor, on) + (i.vendor ? ' with ' + i.vendor : '') }
    } else if (i.openedBy === 'tenant' && i.status === 'open' && age <= 2) {
      tone = i.priority === 'urgent' ? 'urgent' : 'soon'; detail += ' \u00b7 new request from ' + (db.tenants.find((t) => t.id === i.tenantId)?.name ?? 'tenant')
    } else if (i.priority === 'urgent') {
      tone = 'urgent'; detail += ' · urgent · reported ' + relDay(i.reportedOn, on)
    } else if (i.status === 'open') {
      tone = age >= 7 ? 'soon' : 'info'; detail += ' · open since ' + fmtDate(i.reportedOn)
    } else if (i.status === 'waiting') {
      tone = age >= 14 ? 'soon' : 'info'; detail += ' · waiting' + (i.vendor ? ' on ' + i.vendor : '')
    }
    if (!tone) continue
    items.push({ id: 'issue:' + i.id, kind: 'issue', tone, title: i.title, detail, date: i.scheduledFor ?? i.reportedOn, property: p, href: '/propman/maintenance/' + i.id, issue: i })
  }

  // Reminders
  for (const r of db.reminders) {
    if (r.repeat === 'none' && r.completed.length > 0) continue
    const days = daysBetween(on, r.due)
    if (days > REMINDER_WARN_DAYS) continue
    const p = r.propertyId ? props.get(r.propertyId) : undefined
    if (r.propertyId && !p) continue
    const u = p && r.unitId ? p.units.find((x) => x.id === r.unitId) : undefined
    items.push({
      id: 'rem:' + r.id,
      kind: 'reminder',
      tone: days < 0 ? 'urgent' : days <= 1 ? 'soon' : 'info',
      title: r.title,
      detail: (p ? unitName(p, u) + ' · ' : '') + (days < 0 ? 'overdue · was due ' + fmtDate(r.due) : 'due ' + relDay(r.due, on)),
      date: r.due,
      property: p,
      reminder: r,
    })
  }

  // Vacancies (a manager finds the tenants on the places they run)
  for (const p of props.values()) {
    if (isManaged(p)) continue
    for (const u of p.units) {
      if (currentTenant(db.tenants, u.id, on)) continue
      items.push({
        id: 'vacant:' + u.id,
        kind: 'vacancy',
        tone: 'info',
        title: unitName(p, u) + ' is vacant',
        detail: (u.rent ? fmtMoney(u.rent, { cents: false }) + '/mo of rent sitting empty. ' : '') + 'Add the new tenant when it’s leased.',
        date: '9999-12-31',
        property: p,
        href: '/propman/properties/' + p.id,
      })
    }
  }

  // Files waiting for a few words (a receipt with no property yet)
  const waiting = needsAttention(db)
  if (waiting) {
    items.push({
      id: 'files', kind: 'files', tone: 'soon', date: on, href: '/propman/files',
      title: waiting === 1 ? '1 file needs a few words' : waiting + ' files need a few words',
      detail: 'Say which property and what it was for, and it goes in the books.',
    })
  }

  const rank: Record<AgendaTone, number> = { urgent: 0, soon: 1, info: 2 }
  return items.sort((a, b) => rank[a.tone] - rank[b.tone] || (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
}

/** Upcoming dated things for the next N days — the "week ahead" strip. */
export interface UpcomingItem { date: string; title: string; detail: string; kind: AgendaKind; href?: string }

export function upcoming(db: DB, days: number, on: string = today()): UpcomingItem[] {
  const out: UpcomingItem[] = []
  const props = new Map(db.properties.map((p) => [p.id, p]))
  const within = (d?: string) => !!d && d > on && daysBetween(on, d) <= days
  for (const r of db.reminders) {
    if (r.repeat === 'none' && r.completed.length > 0) continue
    if (within(r.due)) out.push({ date: r.due, title: r.title, detail: r.propertyId ? props.get(r.propertyId)?.name ?? '' : 'All properties', kind: 'reminder' })
  }
  for (const i of db.issues) {
    if (i.status !== 'done' && within(i.scheduledFor)) out.push({ date: i.scheduledFor!, title: i.title, detail: (props.get(i.propertyId)?.name ?? '') + (i.vendor ? ' · ' + i.vendor : ''), kind: 'issue', href: '/propman/maintenance/' + i.id })
  }
  for (const t of db.tenants) {
    const p = props.get(t.propertyId)
    if (t.moveOut || (p && isManaged(p)) || !within(t.leaseEnd)) continue
    out.push({ date: t.leaseEnd!, title: 'Lease ends · ' + t.name, detail: props.get(t.propertyId)?.name ?? '', kind: 'lease', href: '/propman/tenants/' + t.id })
  }
  for (const l of db.loans) {
    if (l.closed || !l.dueDay) continue
    const m = loanThisMonth(db, l, on)
    const next = m.due ? addMonths(m.due, 1) : null
    for (const due of [m.paid ? null : m.due, next]) {
      if (due && within(due)) out.push({ date: due, title: 'Mortgage · ' + fmtMoney(l.payment, { cents: false }), detail: (props.get(l.propertyId)?.name ?? '') + ' · ' + l.lender, kind: 'loan', href: '/propman/properties/' + l.propertyId })
    }
  }
  for (const line of rentLines(db, monthKey(on), on)) {
    if (line.state === 'upcoming' && within(line.due)) out.push({ date: line.due, title: 'Rent due · ' + line.tenant.name, detail: unitName(line.property, line.unit), kind: 'rent' })
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
}

export function tenantLabel(t: Tenant, db: DB): string {
  const p = db.properties.find((x) => x.id === t.propertyId)
  const u = p?.units.find((x) => x.id === t.unitId)
  return p ? unitName(p, u) : ''
}

export { unitName }

export function initials(name: string): string {
  const parts = name.replace(/^the\s+/i, '').split(/[\s&]+/).filter(Boolean)
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase()
}
