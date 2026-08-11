-- Add a partial-progress column to EpisodeProgress so the Jellyfin scrobble
-- state machine can persist a "watching" episode position (between 5% and
-- 90%) without promoting it to a fully-watched row. NULL keeps the previous
-- semantics for rows that completed.
ALTER TABLE "EpisodeProgress" ADD COLUMN "progress" REAL;