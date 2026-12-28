#!/usr/bin/env bash
# Runs Elapsen on this machine: the node on :3661 (process runner, no isolation, localhost only) and the site on :3660.
#   bash dev.sh        then open http://localhost:3660
# The studio key is printed in site/data/burn/secrets.json on first start. Ctrl+C stops both.
set -euo pipefail
cd "$(dirname "$0")"
[ -d site/node_modules ] || (cd site && npm install --silent)
trap 'kill 0' EXIT
ELAPSEN_RUNNER=process ELAPSEN_PORT=3661 ELAPSEN_DATA=./data ELAPSEN_TRIAL=0.02 ELAPSEN_TRIAL_PER_CLIENT=500 ELAPSEN_TRIAL_DAY=50 ELAPSEN_MAX_BUDGET=2 ELAPSEN_IDLE=120 node server/main.js &
(cd site && PORT=3660 ELAPSEN_PLAY_NODE=http://127.0.0.1:3661 ELAPSEN_SCAN_NODE=http://127.0.0.1:3661 node server.mjs) &
wait
