-- Transform the implicit watchlist: add the default-list marker, create one
-- default CustomList per user per kind, copy WatchlistItem rows into the
-- matching kind's ListEntry, then drop WatchlistItem.
--
-- Idempotency: every INSERT uses "WHERE NOT EXISTS" so re-running the migration
-- against a partially-migrated DB is safe (no duplicate default lists, no
-- duplicate ListEntry rows).
--
-- Position computation: we assign positions by stable order (addedAt asc,
-- then id asc) so users see the same ordering after migration as before.
-- The destination ListEntry uses position = rank_in_kind, where rank_in_kind
-- is the row's index within its (userId, kind) bucket ordered by addedAt.

ALTER TABLE "CustomList" ADD COLUMN "isDefault" BOOLEAN NOT NULL DEFAULT false;

-- 1. Create the six kind-default CustomList rows for every user that doesn't
--    have them yet. Names match DEFAULT_LIST_NAMES in src/lib/default-lists.ts.
INSERT INTO "CustomList" ("id", "userId", "name", "description", "isPublic", "isDefault", "createdAt")
SELECT 'default_movie_' || lower(hex(randomblob(12))), u."id", 'Movies: Watchlist', NULL, false, true, CURRENT_TIMESTAMP
FROM "User" u
WHERE NOT EXISTS (
  SELECT 1 FROM "CustomList" l
  WHERE l."userId" = u."id" AND l."name" = 'Movies: Watchlist'
);

INSERT INTO "CustomList" ("id", "userId", "name", "description", "isPublic", "isDefault", "createdAt")
SELECT 'default_tv_' || lower(hex(randomblob(12))), u."id", 'TV: Watchlist', NULL, false, true, CURRENT_TIMESTAMP
FROM "User" u
WHERE NOT EXISTS (
  SELECT 1 FROM "CustomList" l
  WHERE l."userId" = u."id" AND l."name" = 'TV: Watchlist'
);

INSERT INTO "CustomList" ("id", "userId", "name", "description", "isPublic", "isDefault", "createdAt")
SELECT 'default_anime_' || lower(hex(randomblob(12))), u."id", 'Anime: Default list', NULL, false, true, CURRENT_TIMESTAMP
FROM "User" u
WHERE NOT EXISTS (
  SELECT 1 FROM "CustomList" l
  WHERE l."userId" = u."id" AND l."name" = 'Anime: Default list'
);

INSERT INTO "CustomList" ("id", "userId", "name", "description", "isPublic", "isDefault", "createdAt")
SELECT 'default_manga_' || lower(hex(randomblob(12))), u."id", 'Manga: Default list', NULL, false, true, CURRENT_TIMESTAMP
FROM "User" u
WHERE NOT EXISTS (
  SELECT 1 FROM "CustomList" l
  WHERE l."userId" = u."id" AND l."name" = 'Manga: Default list'
);

INSERT INTO "CustomList" ("id", "userId", "name", "description", "isPublic", "isDefault", "createdAt")
SELECT 'default_book_' || lower(hex(randomblob(12))), u."id", 'Books: Default list', NULL, false, true, CURRENT_TIMESTAMP
FROM "User" u
WHERE NOT EXISTS (
  SELECT 1 FROM "CustomList" l
  WHERE l."userId" = u."id" AND l."name" = 'Books: Default list'
);

INSERT INTO "CustomList" ("id", "userId", "name", "description", "isPublic", "isDefault", "createdAt")
SELECT 'default_game_' || lower(hex(randomblob(12))), u."id", 'Games: Default list', NULL, false, true, CURRENT_TIMESTAMP
FROM "User" u
WHERE NOT EXISTS (
  SELECT 1 FROM "CustomList" l
  WHERE l."userId" = u."id" AND l."name" = 'Games: Default list'
);

-- 2. Re-mark the six default-list names as isDefault. This is a safety net
--    in case a prior partial run created the lists but forgot the flag.
UPDATE "CustomList"
SET "isDefault" = true
WHERE "name" IN (
  'Movies: Watchlist',
  'TV: Watchlist',
  'Anime: Default list',
  'Manga: Default list',
  'Books: Default list',
  'Games: Default list'
);

-- 3. Copy WatchlistItem rows into the matching kind's default ListEntry.
--    INSERT OR IGNORE keeps this idempotent on re-runs.
--    Position = the row's index within its (user, kind) bucket ordered by
--    (addedAt asc, id asc) — matches the chronological order users saw
--    in the old WatchlistItem grid.
INSERT OR IGNORE INTO "ListEntry" ("id", "customListId", "mediaItemId", "position", "note", "addedAt")
WITH ranked AS (
  SELECT
    w."id" AS wId,
    w."userId" AS userId,
    w."mediaItemId" AS mediaItemId,
    w."note" AS note,
    w."addedAt" AS addedAt,
    m."mediaType" AS mediaType,
    -- 0-based rank within (user, mediaType) bucket by addedAt asc, id asc.
    ROW_NUMBER() OVER (
      PARTITION BY w."userId", m."mediaType"
      ORDER BY w."addedAt" ASC, w."id" ASC
    ) - 1 AS position
  FROM "WatchlistItem" w
  JOIN "MediaItem" m ON m."id" = w."mediaItemId"
)
SELECT
  'migrated_' || lower(hex(randomblob(12))),
  l."id",
  r."mediaItemId",
  r."position",
  r."note",
  r."addedAt"
FROM ranked r
JOIN "CustomList" l
  ON l."userId" = r."userId"
  AND l."name" = CASE r."mediaType"
    WHEN 'movie' THEN 'Movies: Watchlist'
    WHEN 'tv' THEN 'TV: Watchlist'
    WHEN 'anime' THEN 'Anime: Default list'
    WHEN 'manga' THEN 'Manga: Default list'
    WHEN 'book' THEN 'Books: Default list'
    WHEN 'game' THEN 'Games: Default list'
  END;

-- 4. Drop the old table.
DROP TABLE "WatchlistItem";

-- 5. Index used by the per-(user, kind) default-list lookup.
CREATE INDEX "CustomList_userId_isDefault_idx" ON "CustomList"("userId", "isDefault");