import { describe, it, expect, afterEach, beforeEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { buildTestDb } from './helpers.js'
import { initDb } from '../src/db/index.js'
import { activePasswordHash, newPasswordError, savePasswordHash } from '../src/utils/adminPassword.js'

beforeEach(() => { delete process.env.ADMIN_PASSWORD_HASH })
afterEach(() => { delete process.env.ADMIN_PASSWORD_HASH })

describe('activePasswordHash', () => {
  it('treats an empty env var as unset, with and without a row', () => {
    const db = buildTestDb()
    process.env.ADMIN_PASSWORD_HASH = ''
    expect(activePasswordHash(db)).toBeNull()
    savePasswordHash(db, 'from-app')
    expect(db.prepare('SELECT env_fingerprint FROM admin_credential').get()).toEqual({ env_fingerprint: null })
    expect(activePasswordHash(db)).toBe('from-app')
  })

  it('uses the row when the env var has since been unset', () => {
    const db = buildTestDb()
    process.env.ADMIN_PASSWORD_HASH = 'env-one'
    savePasswordHash(db, 'from-app')
    delete process.env.ADMIN_PASSWORD_HASH
    expect(activePasswordHash(db)).toBe('from-app')
  })

  it('lets a newly set env var override a row saved without one', () => {
    const db = buildTestDb()
    savePasswordHash(db, 'from-app')
    process.env.ADMIN_PASSWORD_HASH = 'env-one'
    expect(activePasswordHash(db)).toBe('env-one')
  })
})

describe('admin_credential storage', () => {
  it('allows only the row with id 1', () => {
    const db = buildTestDb()
    expect(() => db.prepare("INSERT INTO admin_credential (id, password_hash) VALUES (2, 'x')").run()).toThrow(/CHECK/)
  })

  it('survives reopening the database', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'admin-credential-'))
    const dbPath = path.join(dir, 'db.sqlite')
    try {
      const first = initDb(dbPath)
      savePasswordHash(first, 'from-app')
      first.close()
      const second = initDb(dbPath)
      expect(activePasswordHash(second)).toBe('from-app')
      second.close()
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('newPasswordError', () => {
  it.each([
    [null, 'newPassword is required'],
    [' '.repeat(16), null],
    [`  ${'a'.repeat(12)}  `, null],
    ['😀'.repeat(8), 'newPassword must be at least 16 characters'],
    ['é'.repeat(36), null],
    ['é'.repeat(37), 'newPassword must be at most 72 bytes'],
  ])('%j -> %j', (value, expected) => { expect(newPasswordError(value)).toBe(expected) })
})
