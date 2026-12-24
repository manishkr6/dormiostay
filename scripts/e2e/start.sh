#!/usr/bin/env bash
# Starts a new, empty PostgreSQL 16 (127.0.0.1:5433) and Redis (127.0.0.1:6379), then migrates and
# seeds the database. Needs Docker and apps/api/.venv. It never replaces a container: if either name
# is taken, it stops. The state file (first argument, or a new temporary file) records what this run
# creates; `scripts/e2e/stop.sh <state file>` removes exactly that.
set -euo pipefail
cd "$(dirname "$0")/../.."
state=${1:-$(mktemp "${TMPDIR:-/tmp}/dormiostay-e2e.XXXXXX")}
if [ -s "$state" ]; then
  echo "E2E_START_REFUSED: $state already records a run." >&2
  exit 1
fi

# Both names are checked before anything is created. A Docker error here also ends the script.
for name in dormiostay-e2e-postgres dormiostay-e2e-redis; do
  taken=$(docker ps --all --quiet --filter "name=^/$name\$")
  if [ -n "$taken" ]; then
    echo "E2E_START_REFUSED: a container named $name already exists. It was not touched." >&2
    exit 1
  fi
done

run_id=$(node -p 'crypto.randomUUID()')
label="dormiostay.e2e.run_id=$run_id"
echo "$run_id" >"$state"
echo "To remove this run's containers: scripts/e2e/stop.sh $state"

# Each ID is recorded before its container starts, so a failed start is cleaned up as well.
docker create --name dormiostay-e2e-postgres --label "$label" --publish 127.0.0.1:5433:5432 \
  --env POSTGRES_USER=neondb_owner --env POSTGRES_PASSWORD=test_owner_password \
  --env POSTGRES_DB=dormiostay_t03_test_e2e postgres:16-alpine >>"$state"
docker create --name dormiostay-e2e-redis --label "$label" --publish 127.0.0.1:6379:6379 \
  redis:7-alpine >>"$state"
{ read -r _ && read -r postgres && read -r redis; } <"$state"
docker start "$postgres" "$redis" >/dev/null

# Over TCP: the image's first start answers only on its Unix socket while it initialises.
for _ in $(seq 60); do
  if docker exec "$postgres" pg_isready --quiet --host 127.0.0.1 \
    --username neondb_owner --dbname dormiostay_t03_test_e2e; then
    cd apps/api
    exec .venv/bin/python -m tests.e2e prepare
  fi
  sleep 0.5
done
echo 'PostgreSQL did not become ready within 30 seconds.' >&2
exit 1
