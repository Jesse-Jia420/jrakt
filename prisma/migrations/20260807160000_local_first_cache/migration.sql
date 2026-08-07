-- Local-first cache layer migration.
--
-- Goal: bring prisma/migrations/ in line with prisma/schema.prisma. Two drifts
-- to fix:
--
--   1. Person / Company / Credit / CompanyCredit tables exist in schema.prisma
--      (since PR-A / commit 59a2605) and exist in dev.db (from a one-off
--      `prisma db push`), but no prior migration ever created them. A fresh
--      install would fail because migrations would never write those tables.
--      We create them here with `IF NOT EXISTS` so the migration is safe on
--      a dev.db that already has them.
--
--   2. MediaItem gained a local-first cache surface: `freshnessUntil`,
--      `bioFreshnessUntil`, `localPosterPath`, `localBackdropPath`,
--      `posterDownloadedAt`, `backdropDownloadedAt`, plus two indexes on
--      `(mediaType, freshnessUntil)` and `(source, freshnessUntil)`.
--
--      SQLite cannot `ALTER TABLE ADD COLUMN IF NOT EXISTS`, so we use the
--      RedefineTables pattern (shadow rebuild) that's already used elsewhere
--      in this directory (see 20260806052806_add_user_default_media_type).
--      Foreign keys are temporarily disabled so the intermediate DROP of
--      MediaItem doesn't cascade-fail Credit/CompanyCredit.

PRAGMA foreign_keys=OFF;

-- =============================================================================
-- Person
-- =============================================================================
CREATE TABLE IF NOT EXISTS "Person" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "source" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "originalName" TEXT,
    "profilePath" TEXT,
    "knownForDepartment" TEXT,
    "biography" TEXT,
    "birthday" TEXT,
    "deathday" TEXT,
    "placeOfBirth" TEXT,
    "metadata" TEXT,
    "cachedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "freshnessUntil" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS "Person_source_sourceId_key" ON "Person"("source", "sourceId");
CREATE INDEX IF NOT EXISTS "Person_name_idx" ON "Person"("name");
CREATE INDEX IF NOT EXISTS "Person_knownForDepartment_idx" ON "Person"("knownForDepartment");

-- =============================================================================
-- Company
-- =============================================================================
CREATE TABLE IF NOT EXISTS "Company" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "source" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "logoPath" TEXT,
    "description" TEXT,
    "country" TEXT,
    "foundedYear" INTEGER,
    "headquarters" TEXT,
    "homepage" TEXT,
    "metadata" TEXT,
    "cachedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "freshnessUntil" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS "Company_source_sourceId_key" ON "Company"("source", "sourceId");
CREATE INDEX IF NOT EXISTS "Company_name_idx" ON "Company"("name");

-- =============================================================================
-- Credit (Person ↔ MediaItem)
-- =============================================================================
CREATE TABLE IF NOT EXISTS "Credit" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "personId" TEXT NOT NULL,
    "mediaItemId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "characterName" TEXT,
    "orderIndex" INTEGER NOT NULL DEFAULT 0,
    "sourceCreditId" TEXT,
    "mediaItemType" TEXT NOT NULL,
    "cachedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Credit_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE CASCADE,
    CONSTRAINT "Credit_mediaItemId_fkey" FOREIGN KEY ("mediaItemId") REFERENCES "MediaItem"("id") ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "Credit_personId_mediaItemId_role_sourceCreditId_key" ON "Credit"("personId", "mediaItemId", "role", "sourceCreditId");
CREATE INDEX IF NOT EXISTS "Credit_mediaItemId_role_idx" ON "Credit"("mediaItemId", "role");
CREATE INDEX IF NOT EXISTS "Credit_personId_role_idx" ON "Credit"("personId", "role");
CREATE INDEX IF NOT EXISTS "Credit_mediaItemType_role_idx" ON "Credit"("mediaItemType", "role");

-- =============================================================================
-- CompanyCredit (Company ↔ MediaItem)
-- =============================================================================
CREATE TABLE IF NOT EXISTS "CompanyCredit" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "companyId" TEXT NOT NULL,
    "mediaItemId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "sourceCreditId" TEXT,
    "cachedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CompanyCredit_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE,
    CONSTRAINT "CompanyCredit_mediaItemId_fkey" FOREIGN KEY ("mediaItemId") REFERENCES "MediaItem"("id") ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "CompanyCredit_companyId_mediaItemId_role_sourceCreditId_key" ON "CompanyCredit"("companyId", "mediaItemId", "role", "sourceCreditId");
CREATE INDEX IF NOT EXISTS "CompanyCredit_mediaItemId_role_idx" ON "CompanyCredit"("mediaItemId", "role");
CREATE INDEX IF NOT EXISTS "CompanyCredit_companyId_role_idx" ON "CompanyCredit"("companyId", "role");

-- =============================================================================
-- MediaItem: add the local-first cache columns via shadow rebuild.
--
-- Shadow rebuild is required because `ALTER TABLE ADD COLUMN` has no
-- `IF NOT EXISTS` clause in SQLite. The shadow table lists every column
-- verbatim from schema.prisma (post-migration) and copies them across
-- column-by-column. All new columns are nullable so existing rows insert
-- cleanly with NULL — old rows are treated as stale by the runtime and
-- are refreshed on their next read.
-- =============================================================================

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
    "cachedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "freshnessUntil" DATETIME,
    "bioFreshnessUntil" DATETIME,
    "localPosterPath" TEXT,
    "localBackdropPath" TEXT,
    "posterDownloadedAt" DATETIME,
    "backdropDownloadedAt" DATETIME
);

INSERT INTO "new_MediaItem" (
    "id", "tmdbId", "mediaType", "title", "originalTitle", "overview",
    "posterPath", "backdropPath", "releaseDate", "year", "runtime", "genres",
    "rating", "voteCount", "popularity", "source", "sourceId", "metadata",
    "cachedAt",
    "freshnessUntil", "bioFreshnessUntil",
    "localPosterPath", "localBackdropPath",
    "posterDownloadedAt", "backdropDownloadedAt"
)
-- New cache columns as NULL — do not SELECT them from old MediaItem (they
-- only exist after a one-off `db push`). NULL = stale for the dispatcher;
-- drop_legacy backfills freshnessUntil / bioFreshnessUntil afterward.
SELECT
    "id", "tmdbId", "mediaType", "title", "originalTitle", "overview",
    "posterPath", "backdropPath", "releaseDate", "year", "runtime", "genres",
    "rating", "voteCount", "popularity", "source", "sourceId", "metadata",
    "cachedAt",
    NULL, NULL,
    NULL, NULL,
    NULL, NULL
FROM "MediaItem";

DROP TABLE "MediaItem";
ALTER TABLE "new_MediaItem" RENAME TO "MediaItem";

-- Existing indexes (carried over from prior migrations) + the two new ones.
CREATE UNIQUE INDEX "MediaItem_source_sourceId_key" ON "MediaItem"("source", "sourceId");
CREATE UNIQUE INDEX "MediaItem_tmdbId_mediaType_key" ON "MediaItem"("tmdbId", "mediaType");
CREATE INDEX "MediaItem_mediaType_popularity_idx" ON "MediaItem"("mediaType", "popularity");
CREATE INDEX "MediaItem_mediaType_year_idx" ON "MediaItem"("mediaType", "year");
CREATE INDEX "MediaItem_source_mediaType_popularity_idx" ON "MediaItem"("source", "mediaType", "popularity");
CREATE INDEX "MediaItem_mediaType_freshnessUntil_idx" ON "MediaItem"("mediaType", "freshnessUntil");
CREATE INDEX "MediaItem_source_freshnessUntil_idx" ON "MediaItem"("source", "freshnessUntil");

PRAGMA foreign_keys=ON;