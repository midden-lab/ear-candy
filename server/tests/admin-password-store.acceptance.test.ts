// Acceptance tests (issue #21): where the admin password hash is stored, which one is active, and the new-password rules.
import { describe, it, expect, afterEach, beforeEach } from 'vitest'
import { createHash } from 'node:crypto'
import { buildTestDb } from './helpers.js'
import { activePasswordHash, newPasswordError, savePasswordHash, MIN_PASSWORD_LENGTH, MAX_PASSWORD_BYTES } from '../src/utils/adminPassword.js'

describe('admin_credential', () => {
  beforeEach(() => { delete process.env.ADMIN_PASSWORD_HASH })
  afterEach(() => { delete process.env.ADMIN_PASSWORD_HASH })

  it('is an empty table on a fresh database and settings gains no column', () => {
    const db = buildTestDb()
    expect(db.prepare('SELECT COUNT(*) AS c FROM admin_credential').get()).toEqual({ c: 0 })
    const cols = (db.prepare('PRAGMA table_info(settings)').all() as { name: string }[]).map(c => c.name)
    expect(cols.filter(c => /password|hash|credential/.test(c))).toEqual([])
  })

  it('follows the active-hash table', () => {
    const db = buildTestDb()
    expect(activePasswordHash(db)).toBeNull()
    process.env.ADMIN_PASSWORD_HASH = 'env-one'
    expect(activePasswordHash(db)).toBe('env-one')
    savePasswordHash(db, 'from-app')
    expect(activePasswordHash(db)).toBe('from-app')
    expect(db.prepare('SELECT id, password_hash, env_fingerprint FROM admin_credential').all()).toEqual([
      { id: 1, password_hash: 'from-app', env_fingerprint: createHash('sha256').update('env-one').digest('hex') },
    ])
    process.env.ADMIN_PASSWORD_HASH = 'env-two'
    expect(activePasswordHash(db)).toBe('env-two')
  })

  it('replaces the row on a second change', () => {
    const db = buildTestDb()
    process.env.ADMIN_PASSWORD_HASH = 'env-one'
    savePasswordHash(db, 'first')
    savePasswordHash(db, 'second')
    expect(db.prepare('SELECT password_hash FROM admin_credential').all()).toEqual([{ password_hash: 'second' }])
  })
})

describe('newPasswordError', () => {
  it('exports the limits', () => { expect([MIN_PASSWORD_LENGTH, MAX_PASSWORD_BYTES]).toEqual([16, 72]) })
  it.each([
    [undefined, 'newPassword is required'],
    [12345678901234567890, 'newPassword is required'],
    ['', 'newPassword is required'],
    ['a'.repeat(15), 'newPassword must be at least 16 characters'],
    ['a'.repeat(16), null],
    ['a'.repeat(72), null],
    ['a'.repeat(73), 'newPassword must be at most 72 bytes'],
  ])('%j -> %j', (value, expected) => { expect(newPasswordError(value)).toBe(expected) })
})
