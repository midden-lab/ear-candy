import { createHash } from 'node:crypto'
import type { Database } from 'better-sqlite3'

// The admin password has two possible sources: the ADMIN_PASSWORD_HASH env var
// and, once it has been changed in the app, the single `admin_credential` row.
// The row remembers a fingerprint of the env var in force at the time of the
// change, so redeploying with a new hash takes over again — the way back in
// when the password is forgotten.

export const MIN_PASSWORD_LENGTH = 16
/** bcrypt silently ignores everything past this many bytes. */
export const MAX_PASSWORD_BYTES = 72

/**
 * Why `value` can't be used as a new password, or null if it can. The minimum
 * counts Unicode code points, the maximum UTF-8 bytes. Nothing is trimmed.
 */
export function newPasswordError(value: unknown): string | null {
  if (typeof value !== 'string' || value === '') return 'newPassword is required'
  if ([...value].length < MIN_PASSWORD_LENGTH) {
    return `newPassword must be at least ${MIN_PASSWORD_LENGTH} characters`
  }
  if (Buffer.byteLength(value, 'utf8') > MAX_PASSWORD_BYTES) {
    return `newPassword must be at most ${MAX_PASSWORD_BYTES} bytes`
  }
  return null
}

/** SHA-256 hex digest of an env hash, or null when there is none. */
function fingerprint(envHash: string | null): string | null {
  return envHash === null ? null : createHash('sha256').update(envHash).digest('hex')
}

/** ADMIN_PASSWORD_HASH as it is right now; an empty value counts as unset. */
function currentEnvHash(): string | null {
  return process.env.ADMIN_PASSWORD_HASH || null
}

/**
 * The bcrypt hash that login must check against, or null if there is none. The
 * stored row wins unless the env var is set to something other than what it was
 * when the row was written.
 */
export function activePasswordHash(db: Database): string | null {
  const envHash = currentEnvHash()
  const row = db.prepare('SELECT password_hash, env_fingerprint FROM admin_credential WHERE id = 1').get() as
    | { password_hash: string; env_fingerprint: string | null }
    | undefined
  if (row && (envHash === null || fingerprint(envHash) === row.env_fingerprint)) {
    return row.password_hash
  }
  return envHash
}

/** Writes or replaces the stored hash, with the current env fingerprint and time. */
export function savePasswordHash(db: Database, hash: string): void {
  db.prepare(`
    INSERT OR REPLACE INTO admin_credential (id, password_hash, env_fingerprint, changed_at)
    VALUES (1, ?, ?, datetime('now'))
  `).run(hash, fingerprint(currentEnvHash()))
}
