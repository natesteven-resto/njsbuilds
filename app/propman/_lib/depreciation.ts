// Depreciation: the yearly write-off for the building and for improvements (Schedule E line 18).
//
// IRS rules used (MACRS, general depreciation system, straight line, mid-month convention):
// - Residential rental buildings and their improvements: 27.5 years. Commercial: 39 years. Land: never.
// - The first year counts from the middle of the month it was placed in service, so a house first
//   rented in March gets 9.5 months in year one. The last year gets whatever is left.
// - What gets depreciated (the "basis"): price paid + closing costs − the land's share.
// Improvements are every transaction coded Capital improvement, each starting on its own date.
// Appliances, carpet and furniture can use a shorter life (5 years); we use the building's life
// for everything and say so, so a tax preparer can shorten those if they want.

import type { DB, Property, Transaction } from './types'

export type AssetKind = 'building' | 'improvement'

export interface Asset {
  id: string
  kind: AssetKind
  label: string
  /** YYYY-MM-DD placed in service. */
  start: string
  /** Cents being depreciated. */
  basis: number
  /** Recovery period in years. */
  life: number
  txId?: string
}

export interface AssetYear extends Asset {
  /** This year's write-off. */
  amount: number
  /** Written off before this year. */
  before: number
  /** Left to write off after this year. */
  left: number
}

export interface PropertyDepreciation {
  property: Property
  year: number
  /** False when the purchase price, date or land value is missing. */
  ready: boolean
  missing: string[]
  assets: AssetYear[]
  building: number
  improvements: number
  total: number
  /** Everything written off through the end of this year. */
  accumulated: number
}

/** Recovery period for a property's type (0 = not depreciable). */
export function lifeFor(p: Property): number {
  if (p.type === 'land') return 0
  if (p.type === 'commercial') return 39
  return 27.5
}

/** When the building started being depreciated: when it was first rented, else when it was bought. */
export function inService(p: Property): string | undefined {
  return p.inServiceDate || p.purchaseDate
}

/** Price + closing costs − land. */
export function buildingBasis(p: Property): number {
  return Math.max(0, (p.purchasePrice ?? 0) + (p.closingCosts ?? 0) - (p.landValue ?? 0))
}

export function missingSetup(p: Property): string[] {
  if (lifeFor(p) === 0) return []
  const out: string[] = []
  if (!p.purchasePrice) out.push('purchase price')
  if (!inService(p)) out.push('purchase date')
  if (p.landValue === undefined) out.push('land value')
  return out
}

/** Write-off by calendar year for one asset, in cents. The years add up to the basis exactly. */
export function scheduleFor(basis: number, start: string, life: number): Map<number, number> {
  const out = new Map<number, number>()
  if (!(basis > 0) || !(life > 0) || !/^\d{4}-\d{2}/.test(start)) return out
  const y0 = parseInt(start.slice(0, 4), 10)
  const m = parseInt(start.slice(5, 7), 10)
  const months = life * 12
  // Months of use per year: 12 − m + 0.5 the first year, then 12 a year until the total reaches the life.
  let used = 0
  let done = 0
  for (let y = y0; used < months - 1e-9; y++) {
    const take = Math.min(y === y0 ? 12 - m + 0.5 : 12, months - used)
    used += take
    const through = used >= months - 1e-9 ? basis : Math.round((basis * used) / months)
    out.set(y, through - done)
    done = through
  }
  return out
}

/** The memo without the "(Manager statement …)" tail, kept short. */
function improvementLabel(t: Transaction): string {
  const memo = t.memo.replace(/\s*\([^()]*statement[^()]*\)\s*$/i, '').trim()
  const s = memo || t.payee || 'Improvement'
  return s.length > 60 ? s.slice(0, 57).trimEnd() + '…' : s
}

function improvementAssets(db: DB, p: Property, life: number): Asset[] {
  return db.transactions
    .filter((t: Transaction) => t.propertyId === p.id && t.categoryId === 'capital_improvement' && t.kind === 'expense' && t.amount > 0)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((t) => ({ id: 'imp-' + t.id, kind: 'improvement' as const, label: improvementLabel(t), start: t.date, basis: t.amount, life, txId: t.id }))
}

export function assetsFor(db: DB, p: Property): Asset[] {
  const life = lifeFor(p)
  if (life === 0) return []
  const out: Asset[] = []
  const start = inService(p)
  const basis = buildingBasis(p)
  if (start && basis > 0 && p.landValue !== undefined) out.push({ id: 'bldg-' + p.id, kind: 'building', label: 'Building', start, basis, life })
  return [...out, ...improvementAssets(db, p, life)]
}

export function depreciationFor(db: DB, p: Property, year: number): PropertyDepreciation {
  const missing = missingSetup(p)
  const assets: AssetYear[] = assetsFor(db, p).map((a) => {
    const sched = scheduleFor(a.basis, a.start, a.life)
    let before = 0, amount = 0
    for (const [y, v] of sched) { if (y < year) before += v; else if (y === year) amount = v }
    return { ...a, amount, before, left: a.basis - before - amount }
  }).filter((a) => a.amount > 0 || a.before > 0 || a.start.slice(0, 4) <= String(year))
  const building = assets.filter((a) => a.kind === 'building').reduce((s, a) => s + a.amount, 0)
  const improvements = assets.filter((a) => a.kind === 'improvement').reduce((s, a) => s + a.amount, 0)
  const accumulated = assets.reduce((s, a) => s + a.before + a.amount, 0)
  return { property: p, year, ready: missing.length === 0, missing, assets, building, improvements, total: building + improvements, accumulated }
}

/** Line 18 for every property, in the order given. */
export function depreciationByProperty(db: DB, properties: Property[], year: number): PropertyDepreciation[] {
  return properties.map((p) => depreciationFor(db, p, year))
}
