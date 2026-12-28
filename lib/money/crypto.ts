/**
 * Money — encryption for bank access tokens at rest.
 *
 * AES-256-GCM with a random 96-bit nonce per value. The key lives only in the
 * server environment (MONEY_ENCRYPTION_KEY: 32 random bytes, base64 or hex),
 * never in the database, so a copy of the database alone cannot reach a bank.
 */

import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

function key(): Buffer {
  const raw = process.env.MONEY_ENCRYPTION_KEY
  if (!raw) throw new Error('MONEY_ENCRYPTION_KEY is not set')
  const k = /^[0-9a-fA-F]{64}$/.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64')
  if (k.length !== 32) throw new Error('MONEY_ENCRYPTION_KEY must be 32 bytes (base64 or 64 hex characters)')
  return k
}

export function seal(plain: string): string {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key(), iv)
  const body = Buffer.concat([c.update(plain, 'utf8'), c.final()])
  return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), body.toString('base64url')].join('.')
}

export function open(sealed: string): string {
  const [v, iv, tag, body] = sealed.split('.')
  if (v !== 'v1' || !iv || !tag || !body) throw new Error('Unrecognized sealed value')
  const d = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64url'))
  d.setAuthTag(Buffer.from(tag, 'base64url'))
  return Buffer.concat([d.update(Buffer.from(body, 'base64url')), d.final()]).toString('utf8')
}
