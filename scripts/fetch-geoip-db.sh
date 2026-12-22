#!/usr/bin/env bash
# Downloads DB-IP's free Lite databases (.mmdb format) for Ear Candy's
# optional GeoIP analytics breakdowns (see server/src/utils/geoip.ts and the
# GEOIP_DB_PATH env var documented in README.md). Analytics work fully without
# this — the country and region breakdowns just stay empty until it's run.
#
# Two free tiers, both zero-signup:
#   (default)  "IP to Country Lite" — a few MB; country breakdown only
#   --city     "IP to City Lite"    — ~60 MB download, ~120 MB uncompressed
#                                     (read into memory whole); adds region
# A region is the state or province name as DB-IP spells it, prefixed by the
# country code (for example "US / California") — City Lite's subdivisions
# carry names but no codes. The Country tier's records carry no subdivision
# field at all, so the admin dashboard's Regions breakdown stays empty unless
# this is run with --city.
# Both tradeoffs (the bigger file being read into memory, and state-level
# resolution being noisier than country-level) are in README.md's Analytics
# section.
#
# Unlike MaxMind's GeoLite2 (which now requires a free account + license
# key), DB-IP's free Lite database is a direct, unauthenticated download —
# no signup needed, so this script needs zero local setup beyond curl.
# It's licensed CC BY 4.0: if you use the resulting country/region data,
# credit DB-IP.com somewhere visible (e.g. your admin analytics page footer).
#
# DB-IP publishes a new file each month, named with that month's date, so
# this needs periodic re-running (roughly monthly) to stay current — it is
# NOT a one-time setup step. The exact file for the current month may not
# be published yet in the first few days of a new month, so this script
# tries the current month first and falls back to the previous month.
#
# Works both for local dev (default destination) and for a production
# deployment (pass the destination on the Droplet's persistent data dir),
# following the same "copy this script over and run it against the real
# data directory" pattern as the one-off scripts in server/scripts/ — see
# CLAUDE.md's Docker & Deployment gotchas for that pattern in general.
#
# Usage:
#   scripts/fetch-geoip-db.sh [--city] [destination-path]
#
#   --city               Download DB-IP's "IP to City Lite" database instead
#                        of the smaller Country Lite one. Required for region
#                        (state/province) breakdowns, which store the state
#                        or province name as DB-IP spells it, prefixed by the
#                        country code (e.g. "US / California"); Country Lite
#                        has no subdivision data, so Regions stays empty with
#                        it.
#                        Default destination is
#                        server/data/geoip/dbip-city-lite.mmdb.
#   destination-path     Where to write the .mmdb file. Defaults to
#                        server/data/geoip/dbip-country-lite.mmdb without
#                        --city, server/data/geoip/dbip-city-lite.mmdb with it.
#
# Examples:
#   scripts/fetch-geoip-db.sh
#   scripts/fetch-geoip-db.sh --city
#   scripts/fetch-geoip-db.sh /opt/ear-candy/data/geoip/dbip-country-lite.mmdb
#   scripts/fetch-geoip-db.sh --city /opt/ear-candy/data/geoip/dbip-city-lite.mmdb
#
# Restart the app after downloading or refreshing either file: the database is
# read into memory once per process (see server/src/utils/geoip.ts), so a file
# swapped under a running container isn't picked up until it restarts.

set -euo pipefail

CITY=0
if [[ "${1:-}" == "--city" ]]; then
  CITY=1
  shift
fi

# The two tiers differ only in the download base URL and the default
# destination; everything after this point (curl check, month/fallback
# logic, gunzip) is shared.
if [[ "$CITY" == "1" ]]; then
  TIER="city"
  BASE_URL="https://download.db-ip.com/free/dbip-city-lite"
  DEFAULT_DEST="server/data/geoip/dbip-city-lite.mmdb"
  DATA_LABEL="country and region"
else
  TIER="country"
  BASE_URL="https://download.db-ip.com/free/dbip-country-lite"
  DEFAULT_DEST="server/data/geoip/dbip-country-lite.mmdb"
  DATA_LABEL="country"
fi
DEST="${1:-$DEFAULT_DEST}"

if ! command -v curl >/dev/null 2>&1; then
  echo "curl is required but was not found on PATH." >&2
  exit 1
fi

DEST_DIR="$(dirname "$DEST")"
mkdir -p "$DEST_DIR"

TMP_GZ="$(mktemp "${TMPDIR:-/tmp}/dbip-${TIER}-lite.XXXXXX.mmdb.gz")"
cleanup() { rm -f "$TMP_GZ"; }
trap cleanup EXIT

# Portable current/previous year-month (bash 3.2 has no associative
# arrays, but plain `date` arithmetic here needs none). BSD date (macOS)
# and GNU date (Linux) disagree on -d/-v flags, so compute "previous month"
# without relying on either — just decrement, wrapping year at January.
CUR_YEAR="$(date +%Y)"
CUR_MONTH="$(date +%m)"

PREV_YEAR="$CUR_YEAR"
PREV_MONTH=$((10#$CUR_MONTH - 1))
if [[ "$PREV_MONTH" -lt 1 ]]; then
  PREV_MONTH=12
  PREV_YEAR=$((CUR_YEAR - 1))
fi
PREV_MONTH_PADDED="$(printf '%02d' "$PREV_MONTH")"

try_download() {
  local year="$1" month="$2"
  local url="${BASE_URL}-${year}-${month}.mmdb.gz"
  echo "Trying $url ..."
  curl -fsSL "$url" -o "$TMP_GZ"
}

if try_download "$CUR_YEAR" "$CUR_MONTH"; then
  echo "Downloaded ${CUR_YEAR}-${CUR_MONTH} release."
elif try_download "$PREV_YEAR" "$PREV_MONTH_PADDED"; then
  echo "Current month's release isn't published yet — used ${PREV_YEAR}-${PREV_MONTH_PADDED} instead."
else
  echo "Could not download either the current or previous month's release from $BASE_URL." >&2
  echo "Check https://db-ip.com/db/lite.php in case DB-IP changed their download URL scheme." >&2
  exit 1
fi

gunzip -c "$TMP_GZ" > "$DEST"
echo
echo "Wrote $DEST"
if [[ "$CITY" == "1" ]]; then
  echo "This is the City Lite tier — region (state/province) breakdowns need it. Point GEOIP_DB_PATH at the path above, then restart the app."
fi
echo "Remember: this file needs periodic re-downloading (about monthly) to stay current — re-run this script to refresh it."
echo "Attribution required by DB-IP's CC BY 4.0 license: credit DB-IP.com wherever this ${DATA_LABEL} data is shown."
