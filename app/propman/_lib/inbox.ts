'use client'

// Receipts by email: each company has a private address. Mail sent there waits in the database's
// inbox until the app (opened by the owner or an editor) moves it into Files here and clears it.

import { useEffect, useState } from 'react'
import { getSupabase, useCloudStatus } from './cloud'
import { today } from './dates'
import { readDoc } from './docintake'
import { saveFile } from './files'
import { addDocs, getDB } from './store'

/** The mail service's address, e.g. abc123@inbound.postmark.app. Empty until it's set up. */
const BASE = process.env.NEXT_PUBLIC_PROPMAN_INBOX_ADDRESS ?? ''

export const inboxOn = () => /^[^@\s+]+@[^@\s]+\.[^@\s]+$/.test(BASE)

/** The company's address: the service's address with the company's code after a +. */
export const inboxAddress = (code: string) => BASE.replace('@', '+' + code + '@')

interface Row { id: string; sender: string; subject: string; name: string; mime: string; data: string }

let busy = false

/** Move emailed files into Files. Safe to call often; does nothing until email is set up. */
export async function pullInbox(bookId: string, canRead: boolean): Promise<number> {
  const sb = getSupabase()
  if (!sb || busy || !inboxOn()) return 0
  busy = true
  let moved = 0
  try {
    for (let round = 0; round < 10; round++) {
      const { data, error } = await sb.from('inbox').select('id, sender, subject, name, mime, data').eq('book_id', bookId).order('received_at').limit(5)
      if (error || !data?.length) break
      for (const row of data as Row[]) {
        // The doc's id comes from the email's, so two devices picking it up at once make one file, not two.
        const docId = 'mail-' + row.id
        if (!getDB().docs.some((d) => d.id === docId)) {
          const bytes = Uint8Array.from(atob(row.data), (c) => c.charCodeAt(0))
          const saved = await saveFile(new File([bytes], row.name, { type: row.mime }), { allowText: true })
          if (!saved.ok) continue
          const note = 'Emailed' + (row.sender ? ' by ' + row.sender : '') + (row.subject ? ': ' + row.subject : '')
          const [doc] = addDocs([{ id: docId, fileId: saved.id, name: row.name, kind: row.mime === 'application/pdf' ? 'other' : 'receipt', addedOn: today(), note: note.slice(0, 300) }])
          if (doc && canRead) void readDoc(doc.id)
          moved++
        }
        await sb.from('inbox').delete().eq('id', row.id).eq('book_id', bookId)
      }
      if (data.length < 5) break
    }
  } catch {
    // Offline: try again later.
  } finally {
    busy = false
  }
  return moved
}

/** Check for emailed files now and then while the app is open (owner and editors). */
export function useInboxPull(onMoved: (n: number) => void) {
  const cloud = useCloudStatus()
  const bookId = cloud.bookId
  const can = !!bookId && !!cloud.role && cloud.role !== 'viewer'
  useEffect(() => {
    if (!can || !bookId || !inboxOn()) return
    const go = () => { void pullInbox(bookId, true).then((n) => { if (n) onMoved(n) }) }
    const first = setTimeout(go, 1500)
    const every = setInterval(() => { if (document.visibilityState === 'visible') go() }, 60_000)
    window.addEventListener('focus', go)
    return () => { clearTimeout(first); clearInterval(every); window.removeEventListener('focus', go) }
  }, [can, bookId, onMoved])
}

/** The company's email address for receipts (made the first time), or null before it's set up. */
export function useInboxAddress(): { address: string | null; renew: () => Promise<void> } {
  const cloud = useCloudStatus()
  const bookId = cloud.bookId
  const can = !!bookId && !!cloud.role && cloud.role !== 'viewer' && inboxOn()
  const [code, setCode] = useState<{ book: string; code: string } | null>(null)
  useEffect(() => {
    const sb = getSupabase()
    if (!can || !sb || !bookId) return
    let live = true
    void sb.rpc('inbox_code', { b: bookId }).then(({ data, error }) => { if (live && !error && typeof data === 'string') setCode({ book: bookId, code: data }) })
    return () => { live = false }
  }, [can, bookId])
  const renew = async () => {
    const sb = getSupabase()
    if (!sb || !bookId) return
    const { data, error } = await sb.rpc('inbox_new_code', { b: bookId })
    if (!error && typeof data === 'string') setCode({ book: bookId, code: data })
  }
  return { address: can && code && code.book === bookId ? inboxAddress(code.code) : null, renew }
}
