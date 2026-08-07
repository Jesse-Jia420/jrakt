-- Drop the legacy `@@unique([tmdbId, mediaType])` constraint and replace it
-- with a partial UNIQUE INDEX that only applies to rows where source='tmdb'.
--
-- Reason: with the v2 local-first refactor, non-TMDB rows (AniList / OpenLibrary
-- / IGDB / manual) use `tmdbId = 0` as a sentinel. The old unique constraint
-- would force every non-TMDB row to live on `(0, mediaType)`, which means a
-- second anilist anime row would collide with the first. The (source, sourceId)
-- unique is the v2 truth; tmdbId uniqueness now only matters for TMDB rows.
--
-- The legacy `tmdbId` lookups (findMediaItemByTmdb, Radarr, seed, import-trakt)
-- still need to be fast, so a plain @@index([tmdbId, mediaType]) is added in
-- prisma/schema.prisma alongside this migration.

DROP INDEX IF EXISTS "MediaItem_tmdbId_mediaType_key";
-- IF NOT EXISTS: safe to re-run after a partial apply where the index was
-- created before a later statement (e.g. freshnessUntil backfill) failed.
CREATE UNIQUE INDEX IF NOT EXISTS "MediaItem_tmdb_source_unique"
  ON "MediaItem"("tmdbId", "mediaType")
  WHERE "source" = 'tmdb';

-- Backfill freshnessUntil for pre-migration rows so they don't trigger
-- eager background refresh on every read. The dispatcher treats NULL as
-- stale; pre-refactor rows were cachedAt recently enough that 30 days
-- forward is a safe default. This is idempotent.
UPDATE "MediaItem"
SET "freshnessUntil" = datetime('now', '+30 days')
WHERE "freshnessUntil" IS NULL;

-- bioFreshnessUntil follows a longer window (90 days) because bio fields
-- almost never change. Idempotent.
UPDATE "MediaItem"
SET "bioFreshnessUntil" = datetime('now', '+90 days')
WHERE "bioFreshnessUntil" IS NULL;