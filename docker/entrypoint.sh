#!/usr/bin/env bash
set -euo pipefail

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "DATABASE_URL is required" >&2
  exit 1
fi

echo "→ prisma generate"
npx prisma generate

# Worker / one-shot containers pass a command (e.g. `npx tsx worker/cron-runner.ts`).
# Honor that CMD instead of always starting the Next.js server.
if [[ $# -gt 0 ]]; then
  echo "→ exec $*"
  exec "$@"
fi

echo "→ prisma db push (sync schema to Postgres)"
npx prisma db push --skip-generate

echo "→ starting Next.js"
exec node server.js
