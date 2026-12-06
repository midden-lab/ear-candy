import fs from 'node:fs'
import { Reader, type CityResponse } from 'maxmind'

// Country/region geolocation is an optional enhancement, not a hard
// dependency of analytics — an operator who hasn't run
// scripts/fetch-geoip-db.sh (or set GEOIP_DB_PATH) still gets working
// traffic/episode analytics, just without geography breakdowns. This module
// must never throw and must never slow the request path waiting on a file
// that isn't there — it resolves the reader once (lazily, on first call)
// and caches the outcome (including "unavailable") for the process
// lifetime, since the underlying .mmdb file doesn't change without a
// restart in this deployment model.
type ReaderState = 'unloaded' | 'unavailable' | 'ready'

let readerState: ReaderState = 'unloaded'
let reader: Reader<CityResponse> | null = null
let loggedUnavailable = false

function warnOnce(message: string): void {
  if (loggedUnavailable) return
  loggedUnavailable = true
  console.warn(`[geoip] ${message}`)
}

function loadReader(): void {
  if (readerState !== 'unloaded') return

  const dbPath = process.env.GEOIP_DB_PATH
  if (!dbPath) {
    readerState = 'unavailable'
    warnOnce('GEOIP_DB_PATH is not set — country and region breakdowns will be unavailable. See scripts/fetch-geoip-db.sh.')
    return
  }
  if (!fs.existsSync(dbPath)) {
    readerState = 'unavailable'
    warnOnce(`GEOIP_DB_PATH (${dbPath}) does not exist — country and region breakdowns will be unavailable. See scripts/fetch-geoip-db.sh.`)
    return
  }

  try {
    reader = new Reader<CityResponse>(fs.readFileSync(dbPath))
    readerState = 'ready'
  } catch {
    readerState = 'unavailable'
    warnOnce(`Failed to parse GeoIP database at ${dbPath} — country and region breakdowns will be unavailable.`)
  }
}

/** Country and region resolved for one IP; either may be null. */
export interface GeoResult {
  country: string | null
  region: string | null
}

const REGION_COUNTRY_PATTERN = /^[A-Z]{2}$/
// Control characters other than tab, format characters (e.g. U+202E
// right-to-left override) and '/' (reserved as the region separator).
const FORBIDDEN_NAME_CHARS = /[\u0000-\u0008\u000A-\u001F\u007F-\u009F\p{Cf}/]/u
const MAX_NAME_CODE_POINTS = 64

// Cleans a subdivision name: rejects forbidden characters on the raw input
// (so a newline is refused, not turned into a space), then NFC-normalises,
// trims and collapses runs of spaces/tabs. Null if unusable.
function cleanSubdivisionName(name: unknown): string | null {
  if (typeof name !== 'string') return null
  if (FORBIDDEN_NAME_CHARS.test(name)) return null
  const cleaned = name.normalize('NFC').trim().replace(/[ \t]+/g, ' ')
  if (cleaned.length === 0) return null
  if (Array.from(cleaned).length > MAX_NAME_CODE_POINTS) return null
  return cleaned
}

// Builds "<country> / <name>" (e.g. "US / California") from the country code
// and the English name of the FIRST subdivision only. DB-IP City Lite carries
// subdivision names but no codes, so `iso_code` is ignored. Reads nothing but
// `subdivisions[0].names.en` — never city, postal or location (PRIV-1:
// nothing finer than region is ever read or stored). Any unexpected shape
// yields null rather than throwing.
function regionFrom(country: unknown, record: unknown): string | null {
  if (typeof country !== 'string' || !REGION_COUNTRY_PATTERN.test(country)) return null
  if (!record || typeof record !== 'object') return null
  const subdivisions: unknown = (record as { subdivisions?: unknown }).subdivisions
  if (!Array.isArray(subdivisions) || subdivisions.length === 0) return null
  const first: unknown = subdivisions[0]
  if (!first || typeof first !== 'object') return null
  const names: unknown = (first as { names?: unknown }).names
  if (!names || typeof names !== 'object') return null
  const name = cleanSubdivisionName((names as { en?: unknown }).en)
  if (name === null) return null
  return `${country} / ${name}`
}

/**
 * Resolves an IP to its ISO country code (e.g. "US") and region (country
 * code plus English subdivision name, e.g. "US / California") with a single
 * database lookup. Either is null if geo
 * resolution is unavailable (no database configured/present/parseable),
 * the IP isn't found (common for private/local IPs in dev), or the record
 * lacks that level — a Country database never has a region. Never throws.
 * The raw IP is used only for this in-memory lookup — it is never
 * persisted; callers store only the returned values.
 */
export async function resolveGeo(ip: string): Promise<GeoResult> {
  loadReader()
  if (readerState !== 'ready' || !reader) return { country: null, region: null }
  try {
    const record = reader.get(ip)
    const country = record?.country?.iso_code ?? null
    return { country, region: regionFrom(country, record) }
  } catch {
    return { country: null, region: null }
  }
}

/**
 * Resolves an IP to an ISO country code (e.g. "US"), or null if geo
 * resolution is unavailable or the IP isn't found. Never throws. A thin
 * wrapper over resolveGeo; see it for the privacy guarantees.
 */
export async function resolveCountry(ip: string): Promise<string | null> {
  return (await resolveGeo(ip)).country
}

/** Test-only: clears the cached reader/state so tests can exercise both
 *  the "no database" and "database present" paths within one process. */
export function __resetGeoipCacheForTests(): void {
  readerState = 'unloaded'
  reader = null
  loggedUnavailable = false
}

/** Test-only: injects a fake reader directly, bypassing file loading —
 *  avoids needing a real (and unavoidably large) .mmdb fixture just to
 *  exercise the "database present and returns a result" path. */
export function __setGeoipReaderForTests(fakeReader: Pick<Reader<CityResponse>, 'get'> | null): void {
  if (fakeReader) {
    reader = fakeReader as Reader<CityResponse>
    readerState = 'ready'
  } else {
    reader = null
    readerState = 'unavailable'
  }
}
