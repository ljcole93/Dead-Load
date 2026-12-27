#!/bin/bash
# Fails if this branch changes or deletes a behavior test that already exists.
# Usage: check-locked-tests.sh <base commit or branch> [true if approved]
set -euo pipefail
changed=$(git diff --no-renames --name-only --diff-filter=MDT "$1...HEAD" -- tests/behavior)
[ -z "$changed" ] && { echo "No locked tests changed."; exit 0; }
echo "Locked tests changed:"
echo "$changed"
if [ "${2:-false}" = "true" ]; then
  echo "Approved with the tests-approved label."
  exit 0
fi
echo "If this is intended, add the tests-approved label to the pull request."
exit 1
