-- CreateTable
CREATE TABLE "NetflixConnection" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "encryptedEmail" TEXT NOT NULL,
    "encryptedPassword" TEXT NOT NULL,
    "profileName" TEXT NOT NULL,
    "lastSyncedAt" DATETIME,
    "lastSyncStatus" TEXT,
    "lastSyncMessage" TEXT,
    "lastSyncItemsAdded" INTEGER NOT NULL DEFAULT 0,
    "encryptedCookies" TEXT,
    "cookiesUpdatedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "NetflixConnection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "NetflixViewingSync" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "netflixTitle" TEXT NOT NULL,
    "watchedAt" DATETIME NOT NULL,
    "tmdbId" INTEGER,
    "mediaType" TEXT,
    "seasonNumber" INTEGER,
    "episodeNumber" INTEGER,
    "mediaItemId" TEXT,
    "importedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "NetflixViewingSync_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "NetflixViewingSync_mediaItemId_fkey" FOREIGN KEY ("mediaItemId") REFERENCES "MediaItem" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "NetflixConnection_userId_key" ON "NetflixConnection"("userId");

-- CreateIndex
CREATE INDEX "NetflixViewingSync_userId_watchedAt_idx" ON "NetflixViewingSync"("userId", "watchedAt");

-- CreateIndex
CREATE INDEX "NetflixViewingSync_userId_importedAt_idx" ON "NetflixViewingSync"("userId", "importedAt");

-- CreateIndex
CREATE UNIQUE INDEX "NetflixViewingSync_userId_netflixTitle_watchedAt_key" ON "NetflixViewingSync"("userId", "netflixTitle", "watchedAt");
