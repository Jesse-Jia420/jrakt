-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT,
    "email" TEXT,
    "emailVerified" DATETIME,
    "image" TEXT,
    "username" TEXT,
    "bio" TEXT,
    "passwordHash" TEXT,
    "watchCountry" TEXT DEFAULT 'US',
    "defaultMediaType" TEXT NOT NULL DEFAULT 'movie',
    "lastExportAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "new_User" ("bio", "createdAt", "email", "emailVerified", "id", "image", "lastExportAt", "name", "passwordHash", "username", "watchCountry") SELECT "bio", "createdAt", "email", "emailVerified", "id", "image", "lastExportAt", "name", "passwordHash", "username", "watchCountry" FROM "User";
DROP TABLE "User";
ALTER TABLE "new_User" RENAME TO "User";
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
