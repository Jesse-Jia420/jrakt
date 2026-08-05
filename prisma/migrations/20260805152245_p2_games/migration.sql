-- CreateTable
CREATE TABLE "GameProgress" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "mediaItemId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'playing',
    "hoursPlayed" INTEGER,
    "startedAt" DATETIME,
    "finishedAt" DATETIME,
    "rating" INTEGER,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "GameProgress_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "GameProgress_mediaItemId_fkey" FOREIGN KEY ("mediaItemId") REFERENCES "MediaItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "GameProgress_userId_status_idx" ON "GameProgress"("userId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "GameProgress_userId_mediaItemId_key" ON "GameProgress"("userId", "mediaItemId");
