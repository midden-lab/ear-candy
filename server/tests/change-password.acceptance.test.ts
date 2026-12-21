// Acceptance tests (issue #21): login and POST /api/admin/change-password.
import { describe, it, expect, afterEach, beforeEach } from 'vitest'
import bcrypt from 'bcrypt'
import type { FastifyInstance } from 'fastify'
import { buildTestApp } from './helpers.js'

const OLD = 'old-password-old-password'
const NEW = 'new-password-new-password'
let app: FastifyInstance

const login = (password: string) => app.inject({ method: 'POST', url: '/api/admin/login', payload: { password } })
async function cookieFor(password: string): Promise<string> {
  const res = await login(password)
  expect(res.statusCode).toBe(200)
  const h = res.headers['set-cookie'] as string | string[]
  return (Array.isArray(h) ? h[0] : h).split(';')[0]
}
const change = (cookie: string, payload: object) => app.inject({ method: 'POST', url: '/api/admin/change-password', headers: { cookie }, payload })
const epoch = () => (app.db.prepare('SELECT session_epoch AS e FROM settings').get() as { e: number }).e

beforeEach(async () => {
  process.env.ADMIN_PASSWORD_HASH = await bcrypt.hash(OLD, 4)
  app = buildTestApp() as unknown as FastifyInstance
})
afterEach(async () => { await app.close(); delete process.env.ADMIN_PASSWORD_HASH })

describe('login', () => {
  it('uses the password saved in the database once there is one', async () => {
    const { savePasswordHash } = await import('../src/utils/adminPassword.js')
    savePasswordHash(app.db, await bcrypt.hash(NEW, 4))
    expect((await login(OLD)).statusCode).toBe(401)
    expect((await login(NEW)).statusCode).toBe(200)
  })
})

describe('change-password', () => {
  it('needs a session', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/admin/change-password', payload: { currentPassword: OLD, newPassword: NEW } })
    expect(res.statusCode).toBe(401)
    expect((await login(OLD)).statusCode).toBe(200)
  })

  it('changes the password, clears the cookie and signs the session out', async () => {
    const cookie = await cookieFor(OLD)
    const before = epoch()
    const res = await change(cookie, { currentPassword: OLD, newPassword: NEW })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ ok: true })
    expect(String(res.headers['set-cookie'])).toMatch(/admin_session=;/)
    expect(epoch()).toBe(before + 1)
    expect((await app.inject({ url: '/api/admin/session', headers: { cookie } })).statusCode).toBe(401)
    expect((await login(OLD)).statusCode).toBe(401)
    expect((await login(NEW)).statusCode).toBe(200)
  })

  it.each([
    [{ newPassword: NEW }, 400, 'currentPassword is required'],
    [{ currentPassword: OLD }, 400, 'newPassword is required'],
    [{ currentPassword: OLD, newPassword: 'short' }, 400, 'newPassword must be at least 16 characters'],
    [{ currentPassword: 'wrong', newPassword: NEW }, 403, 'Current password is incorrect'],
    [{ currentPassword: OLD, newPassword: OLD }, 400, 'newPassword must be different from the current password'],
  ])('rejects %j', async (payload, status, error) => {
    const cookie = await cookieFor(OLD)
    const before = epoch()
    const res = await change(cookie, payload)
    expect([res.statusCode, res.json()]).toEqual([status, { error }])
    expect(epoch()).toBe(before)
    expect((await app.inject({ url: '/api/admin/session', headers: { cookie } })).statusCode).toBe(200)
    expect(app.db.prepare('SELECT COUNT(*) AS c FROM admin_credential').get()).toEqual({ c: 0 })
  })
})
