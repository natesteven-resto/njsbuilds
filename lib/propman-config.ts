/**
 * PropMan's account service is its own Supabase project. It must never fall back to the site's
 * main project or Film Room's. Returns null when it isn't set up yet, so PropMan keeps working
 * on this device only.
 */
export interface PropManConfig { url: string; anonKey: string }

export function getPropManConfig(): PropManConfig | null {
  const url = process.env.NEXT_PUBLIC_PROPMAN_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_PROPMAN_SUPABASE_ANON_KEY
  if (!url || !anonKey) return null
  let parsed: URL
  try { parsed = new URL(url) } catch { return null }
  const local = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'
  const others = [process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_FILMROOM_SUPABASE_URL]
    .map((u) => { try { return u ? new URL(u).hostname : '' } catch { return '' } })
  if (
    others.includes(parsed.hostname) ||
    (!local && parsed.protocol !== 'https:') ||
    parsed.username || parsed.password || parsed.search || parsed.hash ||
    (parsed.pathname !== '/' && parsed.pathname !== '')
  ) return null
  return { url: parsed.origin, anonKey }
}

/** Same-origin redirect target inside /propman only. */
export function safePropManNext(raw: string | null, fallback = '/propman'): string {
  if (!raw || /[\x00-\x1f\\]/.test(raw) || raw.startsWith('//') || raw.includes(':')) return fallback
  let parsed: URL
  try { parsed = new URL(raw, 'https://dummy.invalid') } catch { return fallback }
  if (parsed.origin !== 'https://dummy.invalid') return fallback
  if (parsed.pathname !== '/propman' && !parsed.pathname.startsWith('/propman/')) return fallback
  return parsed.pathname + parsed.search + parsed.hash
}
