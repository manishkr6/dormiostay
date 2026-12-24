#!/usr/bin/env bash
# Removes the containers that one run of scripts/e2e/start.sh created, with their own volumes.
# A container must be recorded in the state file and carry the label of that run. Names are ignored.
set -euo pipefail
state=${1:?usage: scripts/e2e/stop.sh <state file printed by start.sh>}
if [ ! -s "$state" ]; then
  rm -f "$state" # the run stopped before it created anything
  exit 0
fi

{
  read -r run_id
  if [[ ! $run_id =~ ^[0-9a-f-]{36}$ ]]; then
    echo "E2E_STOP_REFUSED: $state is not a state file of start.sh." >&2
    exit 1
  fi
  while read -r id; do
    if [[ ! $id =~ ^[0-9a-f]{64}$ ]]; then
      echo "E2E_STOP_REFUSED: $state holds an invalid container ID." >&2
      exit 1
    fi
    owned=$(docker ps --all --quiet --no-trunc --filter "id=$id" \
      --filter "label=dormiostay.e2e.run_id=$run_id")
    if [ "$owned" = "$id" ]; then
      docker rm --force --volumes "$id" >/dev/null
    else
      echo "Skipped ${id:0:12}: it is gone, or it does not belong to this run." >&2
    fi
  done
} <"$state"
rm -f "$state"
