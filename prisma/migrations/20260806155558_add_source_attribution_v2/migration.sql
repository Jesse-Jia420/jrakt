-- Add source attribution fields to progress tables.
ALTER TABLE "WatchHistory" ADD COLUMN "source" TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE "WatchHistory" ADD COLUMN "sourceLocked" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "WatchHistory" ADD COLUMN "lastSyncedAt" DATETIME;
CREATE INDEX "WatchHistory_userId_mediaItemId_sourceLocked_idx" ON "WatchHistory"("userId", "mediaItemId", "sourceLocked");

ALTER TABLE "EpisodeProgress" ADD COLUMN "source" TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE "EpisodeProgress" ADD COLUMN "sourceLocked" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "EpisodeProgress" ADD COLUMN "lastSyncedAt" DATETIME;
CREATE INDEX "EpisodeProgress_userId_mediaItemId_sourceLocked_idx" ON "EpisodeProgress"("userId", "mediaItemId", "sourceLocked");

ALTER TABLE "MangaProgress" ADD COLUMN "source" TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE "MangaProgress" ADD COLUMN "sourceLocked" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "MangaProgress" ADD COLUMN "lastSyncedAt" DATETIME;
CREATE INDEX "MangaProgress_userId_mediaItemId_sourceLocked_idx" ON "MangaProgress"("userId", "mediaItemId", "sourceLocked");

ALTER TABLE "BookProgress" ADD COLUMN "source" TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE "BookProgress" ADD COLUMN "sourceLocked" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "BookProgress" ADD COLUMN "lastSyncedAt" DATETIME;
CREATE INDEX "BookProgress_userId_mediaItemId_sourceLocked_idx" ON "BookProgress"("userId", "mediaItemId", "sourceLocked");

ALTER TABLE "GameProgress" ADD COLUMN "source" TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE "GameProgress" ADD COLUMN "sourceLocked" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "GameProgress" ADD COLUMN "lastSyncedAt" DATETIME;
CREATE INDEX "GameProgress_userId_mediaItemId_sourceLocked_idx" ON "GameProgress"("userId", "mediaItemId", "sourceLocked");
