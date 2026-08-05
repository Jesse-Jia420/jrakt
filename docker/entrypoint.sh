#!/usr/bin/env bash
set -euo pipefail

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "DATABASE_URL is required" >&2
  exit 1
fi

echo "→ prisma generate"
npx prisma generate

echo "→ prisma db push (sync schema to Postgres)"
npx prisma db push --skip-generate

echo "→ starting Next.js"
exec node server.js
