#!/usr/bin/env bash
# Builds the Web app for the browser tests with a synthetic map key, into an ignored directory of
# its own: apps/web/dist is never written. Values set here take precedence over
# apps/web/.env.local, so a developer's own key never enters this build.
set -euo pipefail
cd "$(dirname "$0")/../.."
VITE_GEOAPIFY_MAP_KEY=synthetic-e2e-map-key \
VITE_MAP_FIXTURE_STYLE_URL='' \
VITE_SUPPORTED_AREA_RADIUS_KM='' \
VITE_DIAGNOSTIC_PREVIEW='' \
  npm run build --workspace @dormiostay/web -- --outDir node_modules/.cache/e2e-dist
