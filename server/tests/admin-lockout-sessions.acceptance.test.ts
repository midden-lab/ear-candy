// Acceptance tests: the login lockout under parallel guesses, and sessions ending when the password hash is replaced.
import { describe, it, expect, afterEach, beforeEach } from 'vitest'
import bcrypt from 'bcrypt'
import type { FastifyInstance } from 'fastify'
import { buildTestApp } from './helpers.js'

const OLD = 'old-password-old-password'
const NEW = 'new-password-new-password'
let app: FastifyInstance

const login = (password: string) => app.inject({ method: 'POST', url: '/api/admin/login', payload: { password } })
const change = (cookie: string, currentPassword: string) =>
  app.inject({ method: 'POST', url: '/api/admin/change-password', headers: { cookie }, payload: { currentPassword, newPassword: NEW } })
const session = async (cookie: string) => (await app.inject({ url: '/api/admin/session', headers: { cookie } })).statusCode
const cookieFor = async (password: string) => String((await login(password)).headers['set-cookie']).split(';')[0]
const count = (codes: number[], code: number) => codes.filter(c => c === code).length

beforeEach(async () => {
  process.env.ADMIN_PASSWORD_HASH = await bcrypt.hash(OLD, 4)
  app = buildTestApp() as unknown as FastifyInstance
})
afterEach(async () => { await app.close(); delete process.env.ADMIN_PASSWORD_HASH })

describe('lockout', () => {
  it('checks at most 10 of 40 parallel wrong logins', async () => {
    const codes = (await Promise.all(Array.from({ length: 40 }, () => login('wrong')))).map(r => r.statusCode)
    expect([count(codes, 401), count(codes, 429)]).toEqual([10, 30])
  })

  it('checks at most 10 of 40 parallel wrong current passwords', async () => {
    const cookie = await cookieFor(OLD)
    const codes = (await Promise.all(Array.from({ length: 40 }, () => change(cookie, 'wrong')))).map(r => r.statusCode)
    expect([count(codes, 403), count(codes, 429)]).toEqual([10, 30])
  })
})

describe('sessions', () => {
  it('end when ADMIN_PASSWORD_HASH is replaced', async () => {
    const cookie = await cookieFor(OLD)
    expect(await session(cookie)).toBe(200)
    process.env.ADMIN_PASSWORD_HASH = await bcrypt.hash(NEW, 4)
    expect(await session(cookie)).toBe(401)
    expect(await session(await cookieFor(NEW))).toBe(200)
  })
})
