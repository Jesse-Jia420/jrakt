#!/usr/bin/env bash
# Minimal scrobble client example — start → pause → stop (auto-watch at >= 80%).
# Usage:
#   export JRKT_HOST=http://localhost:3000
#   export JRKT_TOKEN=jkt_...
#   ./scripts/scrobble-example.sh 1396 tv 1 1

set -euo pipefail

HOST="${JRKT_HOST:-http://localhost:3000}"
TOKEN="${JRKT_TOKEN:?set JRKT_TOKEN}"
TMDB_ID="${1:?tmdb id}"
MEDIA_TYPE="${2:-movie}"
SEASON="${3:-}"
EPISODE="${4:-}"

AUTH=(-H "Authorization: Bearer ${TOKEN}" -H "Content-Type: application/json")

if [[ "$MEDIA_TYPE" == "tv" && -n "$SEASON" && -n "$EPISODE" ]]; then
  BODY=$(printf '{"tmdbId":%s,"mediaType":"tv","seasonNumber":%s,"episodeNumber":%s,"progress":0}' \
    "$TMDB_ID" "$SEASON" "$EPISODE")
else
  BODY=$(printf '{"tmdbId":%s,"mediaType":"%s","progress":0}' "$TMDB_ID" "$MEDIA_TYPE")
fi

echo "→ start"
SESSION=$(curl -s -X POST "${HOST}/api/scrobble/start" "${AUTH[@]}" -d "$BODY")
echo "$SESSION" | jq .
ID=$(echo "$SESSION" | jq -r .id)

echo "→ pause @ 45"
curl -s -X POST "${HOST}/api/scrobble/pause" "${AUTH[@]}" \
  -d "$(printf '{"id":"%s","progress":45}' "$ID")" | jq .

echo "→ stop @ 85 (should mark watched)"
curl -s -X POST "${HOST}/api/scrobble/stop" "${AUTH[@]}" \
  -d "$(printf '{"id":"%s","progress":85}' "$ID")" | jq .
