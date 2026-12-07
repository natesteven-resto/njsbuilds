// Mileage: drives for the rentals are deducted at the IRS standard rate (Schedule E line 6).
// Pure functions so the phone app can reuse them.

import type { DB, Trip } from './types'

/** IRS business standard mileage rate, cents per mile, by year. */
export const IRS_RATES: Record<number, number> = { 2022: 62.5, 2023: 65.5, 2024: 67, 2025: 70, 2026: 72.5 }

/** The rate for a year (the latest known when the IRS hasn't announced it yet). */
export function mileRate(year: number): number {
  if (IRS_RATES[year]) return IRS_RATES[year]
  const years = Object.keys(IRS_RATES).map(Number).sort((a, b) => a - b)
  return year < years[0] ? IRS_RATES[years[0]] : IRS_RATES[years[years.length - 1]]
}

/** The deduction for one trip, cents. */
export const tripValue = (t: Trip) => Math.round(t.miles * mileRate(Number(t.date.slice(0, 4))))

export interface MileageYear { year: number; trips: number; miles: number; amount: number; rate: number }

export function mileageByYear(db: DB): MileageYear[] {
  const by = new Map<number, MileageYear>()
  for (const t of db.trips) {
    const y = Number(t.date.slice(0, 4))
    const m = by.get(y) ?? { year: y, trips: 0, miles: 0, amount: 0, rate: mileRate(y) }
    m.trips++
    m.miles += t.miles
    m.amount += tripValue(t)
    by.set(y, m)
  }
  return [...by.values()].sort((a, b) => b.year - a.year)
}

/** Each property's mileage deduction for a year, cents. */
export function mileageForYear(db: DB, year: number): Map<string, number> {
  const out = new Map<string, number>()
  for (const t of db.trips) if (t.date.startsWith(String(year))) out.set(t.propertyId, (out.get(t.propertyId) ?? 0) + tripValue(t))
  return out
}

/** Miles last logged to a property, to fill in the next trip there. */
export function lastMiles(db: DB, propertyId: string): number | undefined {
  let best: Trip | undefined
  for (const t of db.trips) if (t.propertyId === propertyId && (!best || t.date > best.date || (t.date === best.date && t.createdAt > best.createdAt))) best = t
  return best?.miles
}

export const fmtMiles = (m: number) => (Math.round(m * 10) / 10).toLocaleString('en-US') + ' mi'
