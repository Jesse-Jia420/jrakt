-- Person local-first profile image cache + filmography throttle.
-- These columns landed in schema.prisma with the person image cache work
-- but never got a migration (devs used `db push`). Add them for migrate
-- paths / production DBs that only applied checked-in SQL.

-- SQLite supports ADD COLUMN for nullable fields without a table rebuild.
ALTER TABLE "Person" ADD COLUMN "localProfilePath" TEXT;
ALTER TABLE "Person" ADD COLUMN "profileDownloadedAt" DATETIME;
ALTER TABLE "Person" ADD COLUMN "filmographyFetchedAt" DATETIME;
