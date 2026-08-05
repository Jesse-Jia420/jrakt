-- CreateTable
CREATE TABLE "JellyfinConnection" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "serverUrl" TEXT NOT NULL,
    "apiKey" TEXT NOT NULL,
    "username" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "lastSyncedAt" DATETIME,
    "lastSyncStatus" TEXT,
    "lastSyncMessage" TEXT,
    "lastSyncSessions" INTEGER NOT NULL DEFAULT 0,
    "lastSyncResumes" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "JellyfinConnection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "JellyfinConnection_enabled_idx" ON "JellyfinConnection"("enabled");

-- CreateIndex
CREATE UNIQUE INDEX "JellyfinConnection_userId_serverUrl_key" ON "JellyfinConnection"("userId", "serverUrl");
