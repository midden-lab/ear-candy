# Runbook: refreshing the DB-IP GeoIP database

The analytics dashboard resolves a visitor's country (and, with City Lite, state or province) from a local DB-IP
`.mmdb` file. DB-IP publishes a new file **every month**, so this refresh is recurring maintenance, not a one-time
setup. A stale file keeps working; it just resolves newer address blocks less accurately.

Written so a person or an AI agent can follow it step by step. Every step has a check; stop at the first check that fails.

## What you need from the operator

Ask for these; never guess them, and never write their real values into the repository, a commit or a log:

| Placeholder | Meaning |
| --- | --- |
| `<host>` | The SSH target for the production host (an alias from the operator's own SSH config, or user and address) |
| `<data-dir>` | The host directory mounted into the container at `/app/data` (it holds `db.sqlite`, `uploads/` and `geoip/`) |
| `<container>` | The name of the running app container |
| `<checkout>` | Path to an ear-candy checkout on the machine that runs the commands |

If you are an agent without SSH access to `<host>`, do not try to obtain it: give the operator the commands below, one at a time, and check each output they paste back.

## Which file the deploy uses

The `deploy` job (`.github/workflows/ci-cd.yml`) chooses once per deploy:

- `geoip/dbip-city-lite.mmdb` present in `<data-dir>` → City Lite: country **and** region breakdowns.
- otherwise → `geoip/dbip-country-lite.mmdb`: country only.

The deploy log prints `GeoIP database: <path>` with its choice. The app reads the file once, on first use, so a
refreshed file takes effect on the next deploy or container restart.

## Steps

Run each command **on one line**. A command pasted across several lines runs as several commands on the remote shell.

**1. Check room.** City Lite is about 125 MB on disk and adds about 120 MB to the app's memory.

```bash
ssh <host> 'free -m; df -h <data-dir>'
```

Check: at least about 300 MB available memory and 300 MB free disk. If not, stop and tell the operator.

**2. Take the script from `main`, not from the working tree.** A local checkout can be stale; versions before the
region breakdown have no `--city` option and fail with `dirname: unrecognized option '--city'`.

```bash
git -C <checkout> fetch origin
git -C <checkout> show origin/main:scripts/fetch-geoip-db.sh > /tmp/fetch-geoip-db.sh; grep -c -- '--city' /tmp/fetch-geoip-db.sh
```

Check: the count is greater than 0.

**3. Copy it to the host.**

```bash
scp /tmp/fetch-geoip-db.sh <host>:/tmp/
```

Check: `ssh <host> 'ls -l /tmp/fetch-geoip-db.sh'` shows the file.

**4. Download.** City Lite (use the default path and no flag for Country Lite only):

```bash
ssh <host> 'bash /tmp/fetch-geoip-db.sh --city <data-dir>/geoip/dbip-city-lite.mmdb'
```

Check: the output says `Downloaded <yyyy-mm> release.` and `Wrote …`. Early in a month the script falls back to the
previous month's release, which is expected.

**5. Give the file to the app's user and remove the script.** The container runs as uid 1000.

```bash
ssh <host> 'chown 1000:1000 <data-dir>/geoip/dbip-city-lite.mmdb; rm /tmp/fetch-geoip-db.sh'
```

**6. Verify the file.**

```bash
ssh <host> 'ls -l <data-dir>/geoip/; sha256sum <data-dir>/geoip/dbip-city-lite.mmdb'
```

Check: owner `1000 1000`; size near the previous release's (City Lite was 125,263,009 bytes in 2026-12). To be
certain it is intact, run step 4 locally into a temporary directory and compare the SHA-256 values; they match when
both downloads are the same release.

**7. Activate.** Either deploy as usual, or restart the container:

```bash
ssh <host> 'docker restart <container>'
```

Check: the app's health endpoint answers `"ok":true` (the `verify-production` job does this after a deploy), and
after a few new visits the dashboard's Regions panel starts filling. Events recorded before the switch have no region.

## Switching regions off

Delete `<data-dir>/geoip/dbip-city-lite.mmdb` and deploy or restart. The deploy falls back to Country Lite.

## Attribution

DB-IP Lite data is CC BY 4.0. The admin analytics page already credits DB-IP; keep that credit wherever the data is shown.
