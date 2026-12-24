#!/usr/bin/env bash
# The complete local run of the T-45 browser tests W1-W5. Arguments go to Playwright, for example
# `scripts/e2e/run.sh csp.spec.ts`. The containers that this run created are removed afterwards,
# also after a failure.
set -euo pipefail
cd "$(dirname "$0")/../.."
scripts/e2e/build-web.sh
state=$(mktemp "${TMPDIR:-/tmp}/dormiostay-e2e.XXXXXX")
cleanup() {
  status=$?
  trap - EXIT
  scripts/e2e/stop.sh "$state" || status=$((status ? status : 1))
  exit "$status"
}
trap cleanup EXIT
scripts/e2e/start.sh "$state"
npm run test:e2e --workspace @dormiostay/web -- "$@"
if [ "$#" -eq 0 ]; then node scripts/e2e/check-report.mjs; fi
