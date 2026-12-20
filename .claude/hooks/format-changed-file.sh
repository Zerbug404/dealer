#!/usr/bin/env bash
# PostToolUse hook: format and lint the file Claude just edited.
# Does nothing until the app is scaffolded (no package.json yet).
set -euo pipefail
cd "${CLAUDE_PROJECT_DIR:-.}"
[ -f package.json ] || exit 0
file=$(jq -r '.tool_input.file_path // empty')
[ -n "$file" ] && [ -f "$file" ] || exit 0
case "$file" in
  *.ts|*.tsx|*.js|*.jsx|*.mjs|*.cjs|*.json|*.css|*.md)
    pnpm exec prettier --write --log-level warn "$file" || true ;;
esac
case "$file" in
  *.ts|*.tsx|*.js|*.jsx)
    # Report lint errors back to Claude (exit 2 shows stderr to the model).
    if ! out=$(pnpm exec eslint --fix "$file" 2>&1); then
      echo "$out" >&2
      exit 2
    fi ;;
esac
exit 0
