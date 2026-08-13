-- Index of Movie/Series rows present in a user's Jellyfin library.
-- Populated by ItemAdded/ItemDeleted webhooks and by pull-sync library scans.
CREATE TABLE "JellyfinLibraryItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "connectionId" TEXT NOT NULL,
    "jellyfinItemId" TEXT NOT NULL,
    "tmdbId" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT,
    "addedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "JellyfinLibraryItem_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "JellyfinLibraryItem_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "JellyfinConnection" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "JellyfinLibraryItem_connectionId_jellyfinItemId_key" ON "JellyfinLibraryItem"("connectionId", "jellyfinItemId");
CREATE INDEX "JellyfinLibraryItem_userId_tmdbId_kind_idx" ON "JellyfinLibraryItem"("userId", "tmdbId", "kind");
CREATE INDEX "JellyfinLibraryItem_userId_connectionId_idx" ON "JellyfinLibraryItem"("userId", "connectionId");
