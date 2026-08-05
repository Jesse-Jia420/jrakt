-- v2 Universal Tracker — additive MediaItem refactor + new progress tables
-- See docs/v2-universal-tracker-plan.md (Phase A + B + C).
--
-- This is the *soft* refactor:
--   • `source` column added (default "tmdb"), backfilled from existing rows.
--   • `sourceId` column added (TEXT, nullable), backfilled from `tmdbId`.
--   • New UNIQUE(source, sourceId) for v2 polymorphic items.
--   • Old `tmdbId_mediaType` UNIQUE is preserved (movies/tv flow untouched).
--   • New `MangaProgress` and `BookProgress` tables for AniList + OpenLibrary.

-- Redefine MediaItem with new columns (SQLite pattern: copy → swap)
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;

CREATE TABLE "new_MediaItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "tmdbId" INTEGER NOT NULL,
    "mediaType" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "originalTitle" TEXT,
    "overview" TEXT,
    "posterPath" TEXT,
    "backdropPath" TEXT,
    "releaseDate" TEXT,
    "year" INTEGER,
    "runtime" INTEGER,
    "genres" TEXT,
    "rating" REAL,
    "voteCount" INTEGER,
    "popularity" REAL,
    "source" TEXT NOT NULL DEFAULT 'tmdb',
    "sourceId" TEXT,
    "metadata" TEXT,
    "cachedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO "new_MediaItem" (
    "id", "tmdbId", "mediaType", "title", "originalTitle", "overview",
    "posterPath", "backdropPath", "releaseDate", "year", "runtime",
    "genres", "rating", "voteCount", "popularity", "source", "sourceId",
    "metadata", "cachedAt"
)
SELECT
    "id", "tmdbId", "mediaType", "title", "originalTitle", "overview",
    "posterPath", "backdropPath", "releaseDate", "year", "runtime",
    "genres", "rating", "voteCount", "popularity",
    'tmdb' AS "source", CAST("tmdbId" AS TEXT) AS "sourceId",
    NULL AS "metadata", "cachedAt"
FROM "MediaItem";

DROP TABLE "MediaItem";
ALTER TABLE "new_MediaItem" RENAME TO "MediaItem";

-- Indexes (keep the existing `tmdbId_mediaType` UNIQUE; add a new
-- UNIQUE on (source, sourceId) for v2 polymorphic items).
CREATE UNIQUE INDEX "MediaItem_tmdbId_mediaType_key" ON "MediaItem"("tmdbId", "mediaType");
CREATE INDEX "MediaItem_mediaType_popularity_idx" ON "MediaItem"("mediaType", "popularity");
CREATE INDEX "MediaItem_mediaType_year_idx" ON "MediaItem"("mediaType", "year");
CREATE INDEX "MediaItem_source_mediaType_popularity_idx" ON "MediaItem"("source", "mediaType", "popularity");
CREATE UNIQUE INDEX "MediaItem_source_sourceId_key" ON "MediaItem"("source", "sourceId");

PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- MangaProgress
CREATE TABLE "MangaProgress" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "mediaItemId" TEXT NOT NULL,
    "chapter" INTEGER NOT NULL DEFAULT 0,
    "volumes" INTEGER,
    "readAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "plays" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "MangaProgress_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MangaProgress_mediaItemId_fkey" FOREIGN KEY ("mediaItemId") REFERENCES "MediaItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "MangaProgress_userId_mediaItemId_idx" ON "MangaProgress"("userId", "mediaItemId");
CREATE UNIQUE INDEX "MangaProgress_userId_mediaItemId_readAt_key" ON "MangaProgress"("userId", "mediaItemId", "readAt");

-- BookProgress
CREATE TABLE "BookProgress" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "mediaItemId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'reading',
    "startedAt" DATETIME,
    "finishedAt" DATETIME,
    "currentPage" INTEGER,
    "rating" INTEGER,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "BookProgress_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "BookProgress_mediaItemId_fkey" FOREIGN KEY ("mediaItemId") REFERENCES "MediaItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "BookProgress_userId_status_idx" ON "BookProgress"("userId", "status");
CREATE UNIQUE INDEX "BookProgress_userId_mediaItemId_key" ON "BookProgress"("userId", "mediaItemId");
