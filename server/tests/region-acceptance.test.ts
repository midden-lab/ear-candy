// Acceptance tests for issue #160 (region breakdown), revision 2 (region = country code + subdivision name), written by the
// orchestrator before the build. Builders must make these pass and must not
// edit this file.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import Database from 'better-sqlite3'
import bcrypt from 'bcrypt'
import { runMigrations } from '../src/db/migrate.js'
import * as geoip from '../src/utils/geoip.js'
import { buildTestApp } from './helpers.js'

const CHROME_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'

type GeoFn = (ip: string) => Promise<{ country: string | null; region: string | null }>
type FakeGet = (ip: string) => unknown

// Accessed through the module namespace so a missing export fails the test
// with a clear message instead of failing the whole file at import time.
function resolveGeo(): GeoFn {
  const fn = (geoip as unknown as { resolveGeo?: GeoFn }).resolveGeo
  if (typeof fn !== 'function') throw new Error('geoip.resolveGeo is not exported')
  return fn
}

function setReader(get: FakeGet | null): void {
  const set = geoip.__setGeoipReaderForTests as unknown as (r: { get: FakeGet } | null) => void
  set(get ? { get } : null)
}

function columns(db: Database.Database, table: string): string[] {
  return (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map(c => c.name)
}

describe('migration 8: events.region', () => {
  it('adds a nullable region column on a fresh database and records version 8', () => {
    const db = new Database(':memory:')
    runMigrations(db)
    expect(columns(db, 'events')).toContain('region')
    const v8 = db.prepare('SELECT version, description FROM schema_migrations WHERE version = 8').get()
    expect(v8).toEqual({ version: 8, description: 'events.region' })
    db.prepare("INSERT INTO events (event_type, session_id) VALUES ('page_view', 's')").run()
    const row = db.prepare('SELECT region FROM events').get() as { region: string | null }
    expect(row.region).toBeNull()
  })

  it('adds region to an events table that already holds rows, keeping them', () => {
    const db = new Database(':memory:')
    runMigrations(db)
    // Simulate a database from before version 8: drop the column by
    // rebuilding events without it, and forget the migration.
    db.exec(`
      CREATE TABLE events_old AS SELECT id, event_type, episode_id, season_id, session_id, position_pct, referrer, country, device_type, os, browser, created_at FROM events;
      DROP TABLE events;
      ALTER TABLE events_old RENAME TO events;
      DELETE FROM schema_migrations WHERE version = 8;
    `)
    db.prepare("INSERT INTO events (event_type, session_id, country, created_at) VALUES ('page_view', 'old', 'US', datetime('now'))").run()
    expect(columns(db, 'events')).not.toContain('region')
    runMigrations(db)
    expect(columns(db, 'events')).toContain('region')
    const row = db.prepare("SELECT country, region FROM events WHERE session_id = 'old'").get() as { country: string; region: string | null }
    expect(row).toEqual({ country: 'US', region: null })
  })

  it('is idempotent: running migrations twice does not fail or duplicate version 8', () => {
    const db = new Database(':memory:')
    runMigrations(db)
    runMigrations(db)
    const n = db.prepare('SELECT COUNT(*) as c FROM schema_migrations WHERE version = 8').get() as { c: number }
    expect(n.c).toBe(1)
  })
})

describe('resolveGeo', () => {
  beforeEach(() => geoip.__resetGeoipCacheForTests())
  afterEach(() => geoip.__resetGeoipCacheForTests())

  const n = (country: string, name: unknown) => ({ country: { iso_code: country }, subdivisions: [{ names: { en: name } }] })
  const cases: [string, unknown, { country: string | null; region: string | null }][] = [
    ['US + California', n('US', 'California'), { country: 'US', region: 'US / California' }],
    ['accented name', n('FR', 'Île-de-France'), { country: 'FR', region: 'FR / Île-de-France' }],
    ['decomposed name is NFC-normalised', n('FR', 'Île-de-France'), { country: 'FR', region: 'FR / Île-de-France' }],
    ['first subdivision only', { country: { iso_code: 'CA' }, subdivisions: [{ names: { en: 'Ontario' } }, { names: { en: 'X' } }] }, { country: 'CA', region: 'CA / Ontario' }],
    ['whitespace trimmed and collapsed', n('AU', '  New   South\tWales '), { country: 'AU', region: 'AU / New South Wales' }],
    ['subdivision code ignored', { country: { iso_code: 'US' }, subdivisions: [{ iso_code: 'CA', names: { en: 'California' } }] }, { country: 'US', region: 'US / California' }],
    ['code without name', { country: { iso_code: 'US' }, subdivisions: [{ iso_code: 'CA' }] }, { country: 'US', region: null }],
    ['no English name', { country: { iso_code: 'DE' }, subdivisions: [{ names: { de: 'Bayern' } }] }, { country: 'DE', region: null }],
    ['64 characters accepted', n('US', 'a'.repeat(64)), { country: 'US', region: 'US / ' + 'a'.repeat(64) }],
    ['65 characters rejected', n('US', 'a'.repeat(65)), { country: 'US', region: null }],
    ['64 accented characters accepted', n('US', 'é'.repeat(64)), { country: 'US', region: 'US / ' + 'é'.repeat(64) }],
    ['64 astral characters accepted (counted as code points)', n('US', '𝒜'.repeat(64)), { country: 'US', region: 'US / ' + '𝒜'.repeat(64) }],
    ['65 astral characters rejected', n('US', '𝒜'.repeat(65)), { country: 'US', region: null }],
    ['empty name', n('US', ''), { country: 'US', region: null }],
    ['blank name', n('US', '   '), { country: 'US', region: null }],
    ['newline in name', n('US', 'Cali\nfornia'), { country: 'US', region: null }],
    ['NUL in name', n('US', 'Cali\u0000fornia'), { country: 'US', region: null }],
    ['right-to-left override in name', n('US', 'Cali‮fornia'), { country: 'US', region: null }],
    ['slash in name', n('US', 'Lower / Upper'), { country: 'US', region: null }],
    ['name not a string', n('US', 7), { country: 'US', region: null }],
    ['country database record', { country: { iso_code: 'US' } }, { country: 'US', region: null }],
    ['empty subdivisions', { country: { iso_code: 'US' }, subdivisions: [] }, { country: 'US', region: null }],
    ['subdivisions not an array', { country: { iso_code: 'US' }, subdivisions: 'California' }, { country: 'US', region: null }],
    ['three-letter country', n('USA', 'California'), { country: 'USA', region: null }],
    ['no country', { subdivisions: [{ names: { en: 'California' } }] }, { country: null, region: null }],
    ['not found', null, { country: null, region: null }],
  ]

  it.each(cases)('%s', async (_name, record, expected) => {
    setReader(() => record)
    await expect(resolveGeo()('203.0.113.7')).resolves.toEqual(expected)
  })

  it('returns nulls when the reader throws', async () => {
    setReader(() => { throw new Error('boom') })
    await expect(resolveGeo()('203.0.113.7')).resolves.toEqual({ country: null, region: null })
  })

  it('returns nulls when no database is configured', async () => {
    const saved = process.env.GEOIP_DB_PATH
    delete process.env.GEOIP_DB_PATH
    try {
      await expect(resolveGeo()('203.0.113.7')).resolves.toEqual({ country: null, region: null })
    } finally {
      if (saved !== undefined) process.env.GEOIP_DB_PATH = saved
    }
  })

  it('never reads city, postal or location fields', async () => {
    const touched: string[] = []
    const record = new Proxy(
      { country: { iso_code: 'US' }, subdivisions: [{ names: { en: 'California' } }], city: { names: { en: 'X' } }, postal: { code: '1' }, location: { latitude: 1 } },
      { get(target, prop, receiver) { touched.push(String(prop)); return Reflect.get(target, prop, receiver) } },
    )
    setReader(() => record)
    await expect(resolveGeo()('203.0.113.7')).resolves.toEqual({ country: 'US', region: 'US / California' })
    expect(touched).not.toContain('city')
    expect(touched).not.toContain('postal')
    expect(touched).not.toContain('location')
  })

  it('resolveCountry keeps its behaviour, including a three-letter code', async () => {
    setReader(() => ({ country: { iso_code: 'USA' }, subdivisions: [{ names: { en: 'California' } }] }))
    await expect(geoip.resolveCountry('203.0.113.7')).resolves.toBe('USA')
    setReader(() => ({ country: { iso_code: 'US' }, subdivisions: [{ names: { en: 'California' } }] }))
    await expect(geoip.resolveCountry('203.0.113.7')).resolves.toBe('US')
  })

  it('looks the IP up once per resolveGeo call', async () => {
    let calls = 0
    setReader(() => { calls += 1; return { country: { iso_code: 'US' }, subdivisions: [{ names: { en: 'California' } }] } })
    await resolveGeo()('203.0.113.7')
    expect(calls).toBe(1)
  })
})

describe('event storage', () => {
  beforeEach(() => geoip.__resetGeoipCacheForTests())
  afterEach(() => geoip.__resetGeoipCacheForTests())

  async function post(app: ReturnType<typeof buildTestApp>, session: string, ip = '203.0.113.7') {
    return app.inject({
      method: 'POST',
      url: '/api/analytics/event',
      headers: { 'user-agent': CHROME_UA },
      payload: { event_type: 'page_view', session_id: session },
      remoteAddress: ip,
    })
  }

  it('stores the resolved country and region, and never the IP', async () => {
    setReader(ip => (ip === '203.0.113.7' ? { country: { iso_code: 'US' }, subdivisions: [{ names: { en: 'California' } }] } : null))
    const app = buildTestApp()
    const res = await post(app, 'sess-region')
    expect(res.statusCode).toBe(204)
    const row = app.db.prepare("SELECT * FROM events WHERE session_id = 'sess-region'").get() as Record<string, unknown>
    expect(row.country).toBe('US')
    expect(row.region).toBe('US / California')
    expect(Object.values(row)).not.toContain('203.0.113.7')
  })

  it('stores null region when only a country is known', async () => {
    setReader(() => ({ country: { iso_code: 'US' } }))
    const app = buildTestApp()
    await post(app, 'sess-country-only')
    const row = app.db.prepare("SELECT country, region FROM events WHERE session_id = 'sess-country-only'").get()
    expect(row).toEqual({ country: 'US', region: null })
  })

  it('does not look anything up for excluded IPs', async () => {
    let calls = 0
    setReader(() => { calls += 1; return { country: { iso_code: 'US' }, subdivisions: [{ names: { en: 'California' } }] } })
    const app = buildTestApp()
    app.db.prepare('UPDATE settings SET excluded_analytics_ips = ?').run('203.0.113.7')
    const res = await post(app, 'sess-excluded')
    expect(res.statusCode).toBe(204)
    expect(calls).toBe(0)
  })
})

describe('GET /api/admin/analytics/breakdowns: regions', () => {
  afterEach(() => { delete process.env.ADMIN_PASSWORD_HASH })

  async function authed() {
    process.env.ADMIN_PASSWORD_HASH = await bcrypt.hash('password', 10)
    const app = buildTestApp()
    const login = await app.inject({ method: 'POST', url: '/api/admin/login', payload: { password: 'password' } })
    const setCookie = login.headers['set-cookie'] as string | string[]
    const cookie = (Array.isArray(setCookie) ? setCookie[0] : setCookie).split(';')[0]
    return { app, cookie }
  }

  function insert(app: ReturnType<typeof buildTestApp>, eventType: string, region: string | null, createdAt?: string) {
    if (createdAt) {
      app.db.prepare('INSERT INTO events (event_type, session_id, region, created_at) VALUES (?, ?, ?, ?)').run(eventType, 's', region, createdAt)
    } else {
      app.db.prepare('INSERT INTO events (event_type, session_id, region) VALUES (?, ?, ?)').run(eventType, 's', region)
    }
  }

  it('requires an admin session', async () => {
    const app = buildTestApp()
    const res = await app.inject({ method: 'GET', url: '/api/admin/analytics/breakdowns' })
    expect(res.statusCode).toBe(401)
  })

  it('counts page views per region, descending, excluding nulls, other event types and old events', async () => {
    const { app, cookie } = await authed()
    insert(app, 'page_view', 'US / California')
    insert(app, 'page_view', 'US / California')
    insert(app, 'page_view', 'US / California')
    insert(app, 'page_view', 'CA / Ontario')
    insert(app, 'page_view', null)
    insert(app, 'play_start', 'CA / Ontario')
    insert(app, 'play_start', 'CA / Ontario')
    insert(app, 'page_view', 'GB / England', '2000-01-01 00:00:00')
    const res = await app.inject({ method: 'GET', url: '/api/admin/analytics/breakdowns?days=30', headers: { cookie } })
    expect(res.statusCode).toBe(200)
    const body = res.json() as { regions?: { key: string; count: number }[] }
    expect(body.regions).toEqual([
      { key: 'US / California', count: 3 },
      { key: 'CA / Ontario', count: 1 },
    ])
  })

  it('returns an empty regions list when there is no region data', async () => {
    const { app, cookie } = await authed()
    insert(app, 'page_view', null)
    const res = await app.inject({ method: 'GET', url: '/api/admin/analytics/breakdowns', headers: { cookie } })
    expect((res.json() as { regions?: unknown }).regions).toEqual([])
  })

  it('keeps the existing breakdown keys', async () => {
    const { app, cookie } = await authed()
    const res = await app.inject({ method: 'GET', url: '/api/admin/analytics/breakdowns', headers: { cookie } })
    expect(Object.keys(res.json() as object).sort()).toEqual(['browsers', 'countries', 'devices', 'os', 'referrers', 'regions'])
  })
})
