// Input formatting shared across forms.

/**
 * Format a phone number as it's typed: US numbers become (316) 555-0100, a leading 1 becomes
 * +1 (316) 555-0100. Anything starting with + and another country code is left as typed.
 */
export function formatPhone(raw: string): string {
  const t = raw.trimStart()
  if (t.startsWith('+') && !t.startsWith('+1')) return t
  let d = t.replace(/\D/g, '')
  const plusOne = t.startsWith('+1') || (d.length === 11 && d.startsWith('1'))
  if (plusOne) d = d.slice(1)
  d = d.slice(0, 10)
  if (!d) return plusOne ? '+1 ' : ''
  const out = d.length <= 3 ? '(' + d
    : d.length <= 6 ? '(' + d.slice(0, 3) + ') ' + d.slice(3)
    : '(' + d.slice(0, 3) + ') ' + d.slice(3, 6) + '-' + d.slice(6)
  return (plusOne ? '+1 ' : '') + out
}

/** Keep the user able to delete past a ")" or "-": if they removed only formatting, drop a digit too. */
export function phoneInput(prev: string, next: string): string {
  if (next.length < prev.length && next.replace(/\D/g, '') === prev.replace(/\D/g, '')) {
    const digits = next.replace(/\D/g, '').slice(0, -1)
    return formatPhone(digits)
  }
  return formatPhone(next)
}

export const US_STATES: { code: string; name: string }[] = [
  ['AL', 'Alabama'], ['AK', 'Alaska'], ['AZ', 'Arizona'], ['AR', 'Arkansas'], ['CA', 'California'], ['CO', 'Colorado'],
  ['CT', 'Connecticut'], ['DE', 'Delaware'], ['DC', 'District of Columbia'], ['FL', 'Florida'], ['GA', 'Georgia'], ['HI', 'Hawaii'],
  ['ID', 'Idaho'], ['IL', 'Illinois'], ['IN', 'Indiana'], ['IA', 'Iowa'], ['KS', 'Kansas'], ['KY', 'Kentucky'], ['LA', 'Louisiana'],
  ['ME', 'Maine'], ['MD', 'Maryland'], ['MA', 'Massachusetts'], ['MI', 'Michigan'], ['MN', 'Minnesota'], ['MS', 'Mississippi'],
  ['MO', 'Missouri'], ['MT', 'Montana'], ['NE', 'Nebraska'], ['NV', 'Nevada'], ['NH', 'New Hampshire'], ['NJ', 'New Jersey'],
  ['NM', 'New Mexico'], ['NY', 'New York'], ['NC', 'North Carolina'], ['ND', 'North Dakota'], ['OH', 'Ohio'], ['OK', 'Oklahoma'],
  ['OR', 'Oregon'], ['PA', 'Pennsylvania'], ['RI', 'Rhode Island'], ['SC', 'South Carolina'], ['SD', 'South Dakota'],
  ['TN', 'Tennessee'], ['TX', 'Texas'], ['UT', 'Utah'], ['VT', 'Vermont'], ['VA', 'Virginia'], ['WA', 'Washington'],
  ['WV', 'West Virginia'], ['WI', 'Wisconsin'], ['WY', 'Wyoming'], ['PR', 'Puerto Rico'], ['GU', 'Guam'], ['VI', 'U.S. Virgin Islands'],
].map(([code, name]) => ({ code, name }))

/** ZIP codes: digits and one dash, 12345 or 12345-6789. */
export function formatZip(raw: string): string {
  const d = raw.replace(/\D/g, '').slice(0, 9)
  return d.length > 5 ? d.slice(0, 5) + '-' + d.slice(5) : d
}
