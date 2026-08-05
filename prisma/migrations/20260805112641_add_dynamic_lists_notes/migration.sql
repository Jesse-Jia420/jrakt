-- AlterTable
ALTER TABLE "ListEntry" ADD COLUMN "note" TEXT;

-- CreateTable
CREATE TABLE "DynamicList" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "query" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "DynamicList_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MediaItemNote" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "mediaItemId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "MediaItemNote_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MediaItemNote_mediaItemId_fkey" FOREIGN KEY ("mediaItemId") REFERENCES "MediaItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "DynamicList_userId_idx" ON "DynamicList"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "DynamicList_userId_name_key" ON "DynamicList"("userId", "name");

-- CreateIndex
CREATE INDEX "MediaItemNote_userId_idx" ON "MediaItemNote"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "MediaItemNote_userId_mediaItemId_key" ON "MediaItemNote"("userId", "mediaItemId");
