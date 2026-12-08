#!/usr/bin/env bash
# Runs every test. Usage: bash tests/run-all.sh
set -e
cd "$(dirname "$0")"
for t in calc.test.mjs stage1-logging.test.cjs stage2-goals.test.cjs stage3-body.test.cjs stage4-dashboard.test.cjs stage5-exercise-goals.test.cjs pwa-offline.test.cjs sw-update.test.cjs; do
  echo "=== $t"; node "$t"
done
