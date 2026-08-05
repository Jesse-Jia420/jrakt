-- Real authentication: bcrypt-hashed passwords + email verification flow.
-- See docs/auth.md and src/lib/auth.ts.
--
-- 1. Add nullable passwordHash column to User. OAuth-only users keep it null.
ALTER TABLE "User" ADD COLUMN "passwordHash" TEXT;

-- 2. Migrate the dev user to a password-hashed, pre-verified account.
--    Default dev password is "dev123" — see docs/auth.md.
--    bcrypt cost 12 hash of "dev123":
--      $2a$12$bAW8YV7MjbmBYt6JuYyKn.5/UUP5V3idjK0hgXIbEibeqf.l1vnEq
UPDATE "User"
SET
  "passwordHash" = '$2a$12$bAW8YV7MjbmBYt6JuYyKn.5/UUP5V3idjK0hgXIbEibeqf.l1vnEq',
  "emailVerified" = COALESCE("emailVerified", "createdAt")
WHERE "email" = 'dev@jrakt.local';
