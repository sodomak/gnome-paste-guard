#!/bin/sh
# Run the local checks used before a development snapshot is pushed.
# The live GNOME session is not modified.
set -eu
cd "$(dirname "$0")/.."
npm test
npx eslint .
scripts/check-package.sh
if command -v gitleaks >/dev/null 2>&1; then
    gitleaks detect --no-banner --redact=100 --exit-code 1 --no-git --source .
fi
if command -v gjs >/dev/null 2>&1; then
    gjs -m tests/scanner.gjs
fi
