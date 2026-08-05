-- AlterTable
ALTER TABLE "User" ADD COLUMN "watchCountry" TEXT DEFAULT 'US';

-- CreateTable
CREATE TABLE "ScrobbleSession" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "tmdbId" INTEGER NOT NULL,
    "mediaType" TEXT NOT NULL,
    "seasonNumber" INTEGER,
    "episodeNumber" INTEGER,
    "progress" INTEGER NOT NULL DEFAULT 0,
    "startedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "endedAt" DATETIME,
    "markedWatched" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "ScrobbleSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Airing" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "tmdbId" INTEGER NOT NULL,
    "mediaType" TEXT NOT NULL,
    "date" DATETIME NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT,
    "posterPath" TEXT,
    "seasonNumber" INTEGER NOT NULL DEFAULT 0,
    "episodeNumber" INTEGER NOT NULL DEFAULT 0,
    "episodeTitle" TEXT,
    "stillPath" TEXT
);

-- CreateIndex
CREATE INDEX "ScrobbleSession_userId_startedAt_idx" ON "ScrobbleSession"("userId", "startedAt");

-- CreateIndex
CREATE INDEX "Airing_date_idx" ON "Airing"("date");

-- CreateIndex
CREATE INDEX "Airing_mediaType_date_idx" ON "Airing"("mediaType", "date");

-- CreateIndex
CREATE UNIQUE INDEX "Airing_tmdbId_mediaType_date_kind_seasonNumber_episodeNumber_key" ON "Airing"("tmdbId", "mediaType", "date", "kind", "seasonNumber", "episodeNumber");
