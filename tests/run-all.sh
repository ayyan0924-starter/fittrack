#!/usr/bin/env bash
# Runs every test. Usage: bash tests/run-all.sh
set -e
cd "$(dirname "$0")"
for t in calc.test.mjs stage1-logging.test.cjs stage2-goals.test.cjs stage3-body.test.cjs stage4-dashboard.test.cjs strength.test.mjs v3-stage1-library.test.cjs v3-stage2-logging.test.cjs v3-stage3-goals.test.cjs v3-stage4-plans.test.cjs v3-stage5-calendar.test.cjs v3-dedupe.test.cjs pwa-offline.test.cjs sw-update.test.cjs; do
  echo "=== $t"; node "$t"
done
