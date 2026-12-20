#!/usr/bin/env bash
# Stop hook: before Claude hands back, run unit tests related to changed files.
# Does nothing until the app is scaffolded (no package.json yet).
set -euo pipefail
cd "${CLAUDE_PROJECT_DIR:-.}"
[ -f package.json ] || exit 0
# Avoid loops: if this hook already asked Claude to continue, let it stop.
if [ "$(jq -r '.stop_hook_active // false')" = "true" ]; then exit 0; fi
changed=$(git diff --name-only HEAD -- '*.ts' '*.tsx' 2>/dev/null; git ls-files --others --exclude-standard -- '*.ts' '*.tsx')
[ -n "$changed" ] || exit 0
if ! out=$(pnpm exec vitest related --run $changed 2>&1); then
  echo "Related tests failed. Fix them before finishing:" >&2
  echo "$out" | tail -60 >&2
  exit 2
fi
exit 0
